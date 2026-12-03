import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CreateHrmDecisionSchema, TransitionHrmDecisionSchema } from '@qsystem/contracts';
import { DEFAULT_TENANT_ID, PrismaService, type ScopeViewer } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';

function fail(message: string, status = HttpStatus.BAD_REQUEST): never {
  throw new HttpException({message,code:status === HttpStatus.FORBIDDEN ? 'FORBIDDEN' : status === HttpStatus.CONFLICT ? 'CONFLICT' : 'INVALID_INPUT'}, status);
}
const tenantScope = (viewer: ScopeViewer) => ({ OR: [{tenantId:viewer.tenantId ?? DEFAULT_TENANT_ID}, ...((viewer.tenantId ?? DEFAULT_TENANT_ID) === DEFAULT_TENANT_ID ? [{tenantId:null}] : [])] });
const today = () => new Date(Date.now()+7*3600000).toISOString().slice(0,10);
@Injectable()
export class HrmRecordsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AuditService) private readonly audit: AuditService) {}
  async list(viewer: ScopeViewer) {
    return this.prisma.withIdentity(viewer, async tx => {
      const manage = ['DIRECTOR','HR'].includes(viewer.role);
      const userScope = { ...tenantScope(viewer), ...(manage ? {} : {id:viewer.id}) };
      const scope = {user:userScope};
      const [contracts, decisions, users] = await Promise.all([
        tx.hrmContract.findMany({where:scope,select:{id:true,userId:true,contractNo:true,type:true,status:true,startDate:true,endDate:true,createdById:true,approvedById:true,signedAt:true},orderBy:{endDate:'asc'}}),
        tx.hrmDecision.findMany({where:scope,orderBy:{createdAt:'desc'}}),
        tx.user.findMany({where:userScope,select:{id:true,name:true,status:true,jobTitle:true,department:{select:{name:true}},hrmProfile:{select:{insuranceExpiresAt:true}},hrmDocuments:{where:{category:'CONTRACT',fileUrl:{startsWith:'hrm-private/'}},select:{id:true,title:true}}},orderBy:{name:'asc'}}),
      ]);
      const names = new Map(users.map(u=>[u.id,u.name]));
      const now=today(), in30=new Date(Date.parse(now)+30*86400000).toISOString().slice(0,10);
      const insuranceAlerts = users.flatMap(u => {
        const due=u.hrmProfile?.insuranceExpiresAt?.toISOString().slice(0,10);
        return due&&due<=in30 ? [{userId:u.id,userName:u.name,due,expired:due<now}] : [];
      });
      return {generatedAt:new Date().toISOString(), users:users.map(({hrmProfile,...u})=>u), insuranceAlerts, contracts:contracts.map(c=>{
        const end=c.endDate?.toISOString().slice(0,10)??null, start=c.startDate.toISOString().slice(0,10);
        const alert=c.status==='ACTIVE'&&end?(end<now?'EXPIRED':end<=in30?'EXPIRING':null):null;
        return {...c,userName:names.get(c.userId)??'Nhân sự',startDate:start,endDate:end,alert,displayStatus:alert==='EXPIRED'?'EXPIRED':c.status==='ACTIVE'&&start>now?'FUTURE':c.status};
      }), decisions:decisions.map(d=>({...d,userName:names.get(d.userId)??'Nhân sự'}))};
    });
  }
  async createDecision(viewer:ScopeViewer,raw:unknown) {
    if (!['DIRECTOR','HR'].includes(viewer.role)) fail('Chỉ HR hoặc giám đốc được tạo quyết định',HttpStatus.FORBIDDEN);
    const result=CreateHrmDecisionSchema.safeParse(raw); if(!result.success) fail('Kiểm tra dữ liệu quyết định');
    const input=result.data;
    return this.prisma.withIdentity(viewer,async tx=>{
      if(!await tx.user.findUnique({where:{id:input.userId,...tenantScope(viewer)},select:{id:true}})) fail('Không tìm thấy nhân sự');
      if(input.type==='TRANSFER'&&!input.departmentId) fail('Cần chọn phòng ban mới');
      if(input.type==='APPOINTMENT'&&!input.jobTitle) fail('Cần nhập chức danh mới');
      if(input.departmentId&&!await tx.department.findUnique({where:{id:input.departmentId,...tenantScope(viewer)},select:{id:true}})) fail('Không tìm thấy phòng ban');
      const row = await tx.hrmDecision.create({data:{...input,createdById:viewer.id}});
      await this.audit.writeAuditInTx(tx,{actorId:viewer.id,entity:'HrmDecision',entityId:row.id,action:'CREATE',newData:{code:row.code,type:row.type}});
      return row;
    });
  }
  async transition(viewer:ScopeViewer,id:string,raw:unknown) {
    if (!['DIRECTOR','HR'].includes(viewer.role)) fail('Không có quyền xử lý quyết định',HttpStatus.FORBIDDEN);
    const result=TransitionHrmDecisionSchema.safeParse(raw);if(!result.success) fail('Dữ liệu không hợp lệ');
    const {action,version}=result.data;
    return this.prisma.withIdentity(viewer,async tx=>{
      const row=await tx.hrmDecision.findUnique({where:{id,user:tenantScope(viewer)}});
      if(!row) fail('Không tìm thấy quyết định',HttpStatus.NOT_FOUND);
      const canApprove=viewer.role==='DIRECTOR'&&viewer.id!==row.createdById;
      if(!((action==='SUBMIT'&&row.status==='DRAFT')||(['APPROVE','REJECT'].includes(action)&&row.status==='SUBMITTED'&&canApprove)||(action==='APPLY'&&row.status==='APPROVED'&&viewer.role==='DIRECTOR'&&row.effectiveDate<=today()))) fail('Quy trình không hợp lệ hoặc chưa đến hiệu lực',HttpStatus.CONFLICT);
      const status=action==='SUBMIT'?'SUBMITTED':action==='REJECT'?'REJECTED':action==='APPROVE'?'APPROVED':'APPLIED';
      const claimed=await tx.hrmDecision.updateMany({where:{id,version,status:row.status},data:{status,version:{increment:1},...(action==='APPROVE'?{approvedById:viewer.id}:{}),...(action==='APPLY'?{appliedAt:new Date()}:{} )}});
      if(!claimed.count) fail('Quyết định đã thay đổi',HttpStatus.CONFLICT);
      if(action==='APPLY'&&(row.type==='TRANSFER'||row.type==='APPOINTMENT')){
        await tx.user.update({where:{id:row.userId},data:row.type==='TRANSFER'?{departmentId:row.departmentId}:{jobTitle:row.jobTitle}});
      }
      await this.audit.writeAuditInTx(tx,{actorId:viewer.id,entity:'HrmDecision',entityId:id,action,newData:{status},oldData:{status:row.status}});
      return tx.hrmDecision.findUniqueOrThrow({where:{id}});
    });
  }
}
