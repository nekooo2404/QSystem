import { describe, expect, it, vi } from 'vitest';
import { HrmRecordsService } from '../src/modules/hrm/hrm-records.service';
import type { ScopeViewer } from '../src/prisma/prisma.service';

const director:ScopeViewer={id:'director',role:'DIRECTOR',managedDepartmentIds:[],tenantId:'qsystem-default'};
const base={id:'decision',userId:'employee',type:'TRANSFER',departmentId:'new-dept',createdById:'hr',status:'SUBMITTED',effectiveDate:'2000-01-01',version:2};
function fixture(overrides:Record<string,unknown>={}){
  const decision={...base,...overrides};
  const tx={
    hrmDecision:{findUnique:vi.fn().mockResolvedValue(decision),updateMany:vi.fn().mockResolvedValue({count:1}),findUniqueOrThrow:vi.fn().mockResolvedValue(decision)},
    user:{update:vi.fn().mockResolvedValue({})},
  };
  const prisma={withIdentity:vi.fn(async (_viewer,fn)=>fn(tx))};
  const audit={writeAuditInTx:vi.fn()};
  const service=new HrmRecordsService(prisma as never,audit as never);
  return {service,tx,audit};
}
describe('HR decision workflow',()=>{
  it('rejects self-approval by director',async()=>{
    const {service,tx}=fixture({createdById:'director'});
    await expect(service.transition(director,'decision',{action:'APPROVE',version:2})).rejects.toThrow();
    expect(tx.hrmDecision.updateMany).not.toHaveBeenCalled();
  });
  it('atomically applies department changes and audit after approval',async()=>{
    const {service,tx,audit}=fixture({status:'APPROVED'});
    await service.transition(director,'decision',{action:'APPLY',version:2});
    expect(tx.hrmDecision.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:'decision',version:2,status:'APPROVED'}}));
    expect(tx.user.update).toHaveBeenCalledWith({where:{id:'employee'},data:{departmentId:'new-dept'}});
    expect(audit.writeAuditInTx).toHaveBeenCalled();
  });
  it('blocks application before effective date',async()=>{
    const {service,tx}=fixture({status:'APPROVED',effectiveDate:'2999-01-01'});
    await expect(service.transition(director,'decision',{action:'APPLY',version:2})).rejects.toThrow();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it('blocks stale versions before any employee mutation',async()=>{
    const {service,tx}=fixture({status:'APPROVED'});
    tx.hrmDecision.updateMany.mockResolvedValue({count:0});
    await expect(service.transition(director,'decision',{action:'APPLY',version:1})).rejects.toThrow();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
