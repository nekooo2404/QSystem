'use client';
import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Badge } from '@astryxdesign/core/Badge';
import { Table,TableHeader,TableHeaderCell,TableBody,TableRow,TableCell } from '@astryxdesign/core/Table';
import { Tab,TabList } from '@astryxdesign/core/TabList';
import type { MeResponse } from '@qsystem/contracts';
import { PageHeader, ErrorState, LoadingSkeleton, toast } from '../../components/ui';
import { getLocalDateIso } from '../../lib/date';
import { changeHrmRecord, fetchHrmRecords, type HrmRecordsSnapshot } from './api/records.api';

const statuses:Record<string,string>={ACTIVE:'Hiệu lực',FUTURE:'Chờ hiệu lực',DRAFT:'Nháp',SUBMITTED:'Chờ duyệt',APPROVED:'Đã duyệt',REJECTED:'Từ chối',TERMINATED:'Chấm dứt',EXPIRED:'Hết hạn',APPLIED:'Đã ban hành'};
const types=[{value:'REWARD',label:'Khen thưởng'},{value:'DISCIPLINE',label:'Kỷ luật'},{value:'TRANSFER',label:'Điều chuyển'},{value:'APPOINTMENT',label:'Bổ nhiệm'},{value:'OTHER',label:'Khác'}];

export function RecordsPanel({me,departments,onProfile}:{me:MeResponse;departments:{id:string;name:string}[];onProfile:(id:string)=>void}){
  const [data,setData]=React.useState<HrmRecordsSnapshot|null>(null);
  const [tab,setTab]=React.useState('contracts');
  const [search,setSearch]=React.useState('');
  const [status,setStatus]=React.useState('ALL');
  const [error,setError]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const [userId,setUserId]=React.useState('');
  const [code,setCode]=React.useState('');
  const [type,setType]=React.useState('REWARD');
  const [title,setTitle]=React.useState('');
  const [effectiveDate,setEffectiveDate]=React.useState(getLocalDateIso());
  const [notes,setNotes]=React.useState('');
  const [jobTitle,setJobTitle]=React.useState('');
  const [departmentId,setDepartmentId]=React.useState('');
  const [signingContract,setSigningContract]=React.useState('');
  const [signedDoc,setSignedDoc]=React.useState('');
  const manage=me.role==='DIRECTOR'||me.role==='HR';
  const reload=React.useCallback(async()=>{try{setData(await fetchHrmRecords());setError(false);}catch{setError(true);}},[]);
  React.useEffect(()=>{void reload();const timer=window.setInterval(reload,15000);return()=>window.clearInterval(timer);},[reload]);
  async function mutate(path:string,body:unknown,method='PATCH'){
    if(busy)return;setBusy(true);
    try{await changeHrmRecord(path,body,method);await reload();toast.success('Đã cập nhật hồ sơ');}
    catch{toast.error('Không xử lý được. Kiểm tra quyền, bước duyệt và dữ liệu.');}
    finally{setBusy(false);}
  }
  if(error&&!data)return <ErrorState title="Không tải được hồ sơ quản trị" onRetry={reload}/>;
  if(!data)return <LoadingSkeleton rows={6} label="Đang tải hợp đồng và quyết định"/>;
  const query=search.trim().toLocaleLowerCase('vi-VN');
  const contracts=data.contracts.filter(c=>(status==='ALL'||c.displayStatus===status)&&`${c.contractNo} ${c.userName}`.toLocaleLowerCase('vi-VN').includes(query));
  const decisions=data.decisions.filter(d=>(status==='ALL'||d.status===status)&&`${d.code} ${d.title} ${d.userName}`.toLocaleLowerCase('vi-VN').includes(query));
  const signing=data.contracts.find(c=>c.id===signingContract);
  return <VStack gap={4}>
    <PageHeader title="Hợp đồng & quyết định" subtitle="Quản lý hồ sơ, kiểm soát phê duyệt và mốc hiệu lực" actions={<Button label="Làm mới" variant="secondary" onClick={reload}/>}/>
    <HStack gap={3} wrap="wrap">
      <Card padding={4}><Text color="secondary">Đang hiệu lực</Text><Heading level={2}>{data.contracts.filter(c=>c.displayStatus==='ACTIVE').length}</Heading></Card>
      <Card padding={4}><Text color="secondary">Sắp hết hạn 30 ngày</Text><Heading level={2}>{data.contracts.filter(c=>c.alert==='EXPIRING').length}</Heading></Card>
      <Card padding={4}><Text color="secondary">Cần phê duyệt</Text><Heading level={2}>{data.contracts.filter(c=>c.status==='SUBMITTED').length+data.decisions.filter(d=>d.status==='SUBMITTED').length}</Heading></Card>
      <Card padding={4}><Text color="secondary">Chờ ký</Text><Heading level={2}>{data.contracts.filter(c=>c.status==='APPROVED').length}</Heading></Card>
    </HStack>
    <TabList value={tab} onChange={v=>{setTab(v);setStatus('ALL');setSearch('');}} hasDivider size="sm">
      <Tab value="contracts" label="Hợp đồng"/><Tab value="decisions" label="Quyết định"/><Tab value="alerts" label="Cảnh báo"/>
    </TabList>
    <HStack gap={2} wrap="wrap"><TextInput label="Tìm kiếm" placeholder="Mã hồ sơ, tên nhân sự…" value={search} onChange={setSearch}/><Selector label="Trạng thái" value={status} onChange={setStatus} options={[{value:'ALL',label:'Tất cả'},...Object.entries(statuses).map(([value,label])=>({value,label}))]}/></HStack>
    {tab==='contracts'&&<VStack gap={3}>
      {manage&&<HStack gap={2} wrap="wrap"><Selector label="Nhân sự" value={userId} onChange={setUserId} options={data.users.map(u=>({value:u.id,label:u.name}))}/><Button label="Mở hồ sơ để lập hợp đồng / tải tài liệu ký" variant="primary" isDisabled={!userId} onClick={()=>onProfile(userId)}/></HStack>}
      <Table><TableHeader><TableRow isHeaderRow>{['Số hợp đồng','Nhân sự','Bắt đầu','Kết thúc','Trạng thái','Xử lý'].map(t=><TableHeaderCell key={t}>{t}</TableHeaderCell>)}</TableRow></TableHeader><TableBody>{contracts.map(c=><TableRow key={c.id}>
        <TableCell>{c.contractNo}</TableCell><TableCell><Button label={c.userName} variant="ghost" size="sm" onClick={()=>onProfile(c.userId)}/></TableCell><TableCell>{c.startDate}</TableCell><TableCell>{c.endDate??'Không thời hạn'}</TableCell>
        <TableCell><Badge label={c.status==='APPROVED'?'Chờ ký':c.alert==='EXPIRING'?'Sắp hết hạn':statuses[c.displayStatus]??'Không xác định'} variant={c.alert?'warning':c.displayStatus==='ACTIVE'?'success':'info'}/></TableCell>
        <TableCell><HStack gap={1} wrap="wrap">
          {manage&&c.status==='DRAFT'&&<Button label="Trình duyệt" variant="secondary" size="sm" isDisabled={busy} onClick={()=>void mutate(`/api/org/hrm/contracts/${c.id}`,{status:'SUBMITTED'})}/>}
          {me.role==='DIRECTOR'&&c.status==='SUBMITTED'&&c.createdById!==me.id&&<><Button label="Duyệt" variant="secondary" size="sm" isDisabled={busy} onClick={()=>void mutate(`/api/org/hrm/contracts/${c.id}`,{status:'APPROVED'})}/><Button label="Từ chối" variant="ghost" size="sm" isDisabled={busy} onClick={()=>void mutate(`/api/org/hrm/contracts/${c.id}`,{status:'REJECTED'})}/></>}
          {manage&&c.status==='REJECTED'&&<Button label="Mở lại nháp" variant="secondary" size="sm" onClick={()=>void mutate(`/api/org/hrm/contracts/${c.id}`,{status:'DRAFT'})}/>}
          {me.role==='DIRECTOR'&&c.status==='APPROVED'&&<Button label="Ghi nhận bản ký ngoài" variant="secondary" size="sm" onClick={()=>{setSigningContract(c.id);setSignedDoc('');}}/>}
          {me.role==='DIRECTOR'&&c.status==='ACTIVE'&&c.alert==='EXPIRED'&&<Button label="Chốt hết hạn" variant="secondary" size="sm" onClick={()=>void mutate(`/api/org/hrm/contracts/${c.id}`,{status:'EXPIRED'})}/>}
        </HStack></TableCell></TableRow>)}</TableBody></Table>
      {signing&&<Card padding={4}><VStack gap={3}><Heading level={3}>Ghi nhận hợp đồng đã ký ngoài · {signing.contractNo}</Heading><Text color="secondary">Chọn bản hợp đồng đã ký thật đã tải vào hồ sơ. Đây là xác nhận lưu trữ, không phải ký số hoặc kiểm định chứng thư.</Text><Selector label="Tài liệu hợp đồng" value={signedDoc} onChange={setSignedDoc} options={(data.users.find(u=>u.id===signing.userId)?.hrmDocuments??[]).map(d=>({value:d.id,label:d.title}))}/><Button label="Xác nhận đã kiểm tra bản ký" variant="primary" isDisabled={!signedDoc||busy} onClick={()=>void mutate(`/api/org/hrm/contracts/${signing.id}`,{status:'ACTIVE',signedDocumentId:signedDoc,attestExternalSignature:true})}/><Button label="Đóng" variant="ghost" onClick={()=>setSigningContract('')}/></VStack></Card>}
    </VStack>}
    {tab==='decisions'&&<VStack gap={3}>
      {manage&&<Card padding={4}><VStack gap={3}><Heading level={3}>Khởi tạo quyết định</Heading><HStack gap={2} wrap="wrap"><Selector label="Nhân sự" value={userId} onChange={setUserId} options={data.users.map(u=>({value:u.id,label:u.name}))}/><Selector label="Loại" value={type} onChange={setType} options={types}/><TextInput label="Số quyết định" value={code} onChange={setCode}/><TextInput label="Tiêu đề" value={title} onChange={setTitle}/><TextInput label="Ngày hiệu lực (YYYY-MM-DD)" value={effectiveDate} onChange={setEffectiveDate}/></HStack><HStack gap={2} wrap="wrap">{type==='APPOINTMENT'&&<TextInput label="Chức danh mới" value={jobTitle} onChange={setJobTitle}/>}
        {type==='TRANSFER'&&<Selector label="Phòng ban mới" value={departmentId} onChange={setDepartmentId} options={departments.map(d=>({value:d.id,label:d.name}))}/>}<TextInput label="Ghi chú" value={notes} onChange={setNotes}/><Button label="Lưu bản nháp" variant="primary" isDisabled={busy||!userId||!code||!title} onClick={()=>void mutate('/api/org/hrm/decisions',{userId,code,type,title,effectiveDate,notes,jobTitle:type==='APPOINTMENT'?jobTitle:undefined,departmentId:type==='TRANSFER'?departmentId:undefined},'POST')}/></HStack></VStack></Card>}
      <Table><TableHeader><TableRow isHeaderRow>{['Số quyết định','Nội dung','Nhân sự','Hiệu lực','Trạng thái','Xử lý'].map(t=><TableHeaderCell key={t}>{t}</TableHeaderCell>)}</TableRow></TableHeader><TableBody>{decisions.map(d=><TableRow key={d.id}><TableCell>{d.code}</TableCell><TableCell><VStack gap={1}><Text weight="semibold">{d.title}</Text><Text size="sm" color="secondary">{types.find(t=>t.value===d.type)?.label}</Text></VStack></TableCell><TableCell>{d.userName}</TableCell><TableCell>{d.effectiveDate}</TableCell><TableCell>{statuses[d.status]??'Không xác định'}</TableCell><TableCell><HStack gap={1} wrap="wrap">
        {manage&&d.status==='DRAFT'&&<Button size="sm" label="Trình duyệt" variant="secondary" onClick={()=>void mutate(`/api/org/hrm/decisions/${d.id}`,{action:'SUBMIT',version:d.version})} isDisabled={busy}/>}
        {me.role==='DIRECTOR'&&d.status==='SUBMITTED'&&d.createdById!==me.id&&<><Button size="sm" label="Duyệt" variant="secondary" onClick={()=>void mutate(`/api/org/hrm/decisions/${d.id}`,{action:'APPROVE',version:d.version})} isDisabled={busy}/><Button size="sm" label="Từ chối" variant="ghost" onClick={()=>void mutate(`/api/org/hrm/decisions/${d.id}`,{action:'REJECT',version:d.version})} isDisabled={busy}/></>}
        {me.role==='DIRECTOR'&&d.status==='APPROVED'&&d.effectiveDate<=getLocalDateIso()&&<Button label="Ban hành" size="sm" variant="primary" isDisabled={busy} onClick={()=>void mutate(`/api/org/hrm/decisions/${d.id}`,{action:'APPLY',version:d.version})}/>}
      </HStack></TableCell></TableRow>)}</TableBody></Table>
    </VStack>}
    {tab==='alerts'&&<Table><TableHeader><TableRow isHeaderRow><TableHeaderCell>Hồ sơ</TableHeaderCell><TableHeaderCell>Nhân sự</TableHeaderCell><TableHeaderCell>Hạn chót</TableHeaderCell><TableHeaderCell>Cảnh báo</TableHeaderCell></TableRow></TableHeader><TableBody>{data.insuranceAlerts.filter(a=>a.userName.toLocaleLowerCase('vi-VN').includes(query)).map(a=><TableRow key={a.userId}><TableCell>Bảo hiểm</TableCell><TableCell>{a.userName}</TableCell><TableCell>{a.due}</TableCell><TableCell><Badge label={a.expired?'Đã hết hạn':'Cần gia hạn'} variant="warning"/></TableCell></TableRow>)}{contracts.filter(c=>c.alert).map(c=><TableRow key={c.id}><TableCell>{c.contractNo}</TableCell><TableCell>{c.userName}</TableCell><TableCell>{c.endDate}</TableCell><TableCell><Badge label={c.alert==='EXPIRED'?'Đã hết hạn':'Cần gia hạn'} variant="warning"/></TableCell></TableRow>)}</TableBody></Table>}
    <Text size="sm" color="secondary">Tự làm mới mỗi 15 giây · {new Date(data.generatedAt).toLocaleTimeString('vi-VN')}</Text>
  </VStack>;
}
