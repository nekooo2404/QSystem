'use client';
import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Badge } from '@astryxdesign/core/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from '@astryxdesign/core/Table';
import { useSession } from '../../../lib/auth/session-context';
import { ErrorState, LoadingSkeleton, PageHeader, toast } from '../../../components/ui';
import { getLocalDateIso, addLocalDaysIso } from '../../../lib/date';
import { loadWorkload, mutateOperation, type WorkloadSnapshot } from '../api/operations.api';

export function WorkloadPanel({ onBack }: { onBack: () => void }) {
  const { me } = useSession();
  const [from, setFrom] = React.useState(getLocalDateIso());
  const [to, setTo] = React.useState(addLocalDaysIso(6));
  const [data, setData] = React.useState<WorkloadSnapshot | null>(null);
  const [error, setError] = React.useState(false);
  const [selected, setSelected] = React.useState('');
  const [recipient, setRecipient] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const reload = React.useCallback(async () => {
    try { setData(await loadWorkload(from,to)); setError(false); }
    catch { setError(true); }
  },[from,to]);
  React.useEffect(()=>{void reload(); const timer=window.setInterval(reload,15000);return()=>window.clearInterval(timer);},[reload]);
  const task = data?.tasks.find(t=>t.id===selected);
  const scheduleDays:string[]=[];
  if(task?.startDate && task.estimatedHours!=null && Number.isFinite(Date.parse(task.startDate)) && Number.isFinite(Date.parse(task.dueDate))){
    for(let t=Date.parse(task.startDate),end=Date.parse(task.dueDate);t<=end&&t-Date.parse(task.startDate)<=3660*86400000;t+=86400000){
      const date=new Date(t);if(date.getUTCDay()!==0&&date.getUTCDay()!==6)scheduleDays.push(date.toISOString().slice(0,10));
    }
  }
  const withinWindow=!!data&&scheduleDays.length>0&&scheduleDays.every(d=>d>=data.from&&d<=data.to);
  const share=scheduleDays.length?(task?.estimatedHours??0)/scheduleDays.length:0;
  const candidates = (data?.people ?? []).filter(p=>p.status==='ACTIVE' && p.userId!==task?.assigneeId).map(p=>({
    ...p, fits:withinWindow&&!p.unscheduled.length&&scheduleDays.every(day=>p.daily.some(d=>d.day===day&&d.capacity-d.hours>=share))
  })).sort((a,b)=>Number(b.fits)-Number(a.fits)||(b.capacityHours-b.plannedHours)-(a.capacityHours-a.plannedHours));
  async function transfer() {
    if (!task || !recipient || busy) return;
    setBusy(true);
    try { await mutateOperation(`/api/org/tasks/${task.id}`,{assigneeId:recipient,version:task.version}); setSelected(''); setRecipient(''); await reload(); toast.success('Đã chuyển giao công việc'); }
    catch { toast.error('Không chuyển giao được. Kiểm tra quyền và tải lại dữ liệu.'); }
    finally { setBusy(false); }
  }
  return <VStack gap={4}>
    <PageHeader title="Phân bổ công việc" subtitle="Cảnh báo tải theo ngày làm việc và nghỉ phép đã duyệt" actions={<Button label="Về dự án" variant="secondary" onClick={onBack}/>}/>
    <HStack gap={2} wrap="wrap"><TextInput label="Từ ngày (YYYY-MM-DD)" value={from} onChange={setFrom}/><TextInput label="Đến ngày (YYYY-MM-DD)" value={to} onChange={setTo}/><Button label="Làm mới" variant="secondary" onClick={reload}/></HStack>
    {error && <ErrorState title="Không tải được workload" description="Kiểm tra ngày hợp lệ và khoảng thời gian không quá 31 ngày." onRetry={reload}/>}
    {!data && !error && <LoadingSkeleton rows={5} label="Đang tính phân bổ công việc"/>}
    {data && <>
      <HStack gap={3} wrap="wrap">
        <Card padding={4}><Text color="secondary">Nhân sự quá tải</Text><Heading level={2}>{data.people.filter(p=>p.overloaded).length}</Heading></Card>
        <Card padding={4}><Text color="secondary">Việc trùng nghỉ phép</Text><Heading level={2}>{data.people.reduce((s,p)=>s+p.conflicts.length,0)}</Heading></Card>
        <Card padding={4}><Text color="secondary">Việc thiếu lịch / ước tính</Text><Heading level={2}>{data.people.reduce((s,p)=>s+p.unscheduled.length,0)}</Heading></Card>
      </HStack>
      <Card padding={3}><VStack gap={2}>
        <Heading level={3}>Tải công việc theo ngày</Heading>
        <Text color="secondary" size="sm">Mặc định 8 giờ/ngày từ thứ Hai đến thứ Sáu; nghỉ phép được trừ khỏi năng lực. Đây là ước tính, không phải giờ chấm công.</Text>
        <Table><TableHeader><TableRow isHeaderRow><TableHeaderCell>Nhân sự</TableHeaderCell><TableHeaderCell>Việc mở</TableHeaderCell><TableHeaderCell>Tải / Năng lực</TableHeaderCell>{(data.people[0]?.daily??[]).map(d=><TableHeaderCell key={d.day}>{d.day.slice(8)}/{d.day.slice(5,7)}</TableHeaderCell>)}<TableHeaderCell>Cảnh báo</TableHeaderCell></TableRow></TableHeader><TableBody>
          {data.people.map(p=><TableRow key={p.userId}><TableCell>{p.name}</TableCell><TableCell>{p.activeTasks}</TableCell><TableCell>{p.plannedHours}/{p.capacityHours}h</TableCell>{p.daily.map(d=><TableCell key={d.day}><Badge label={`${d.hours}/${d.capacity}`} variant={d.hours>d.capacity?'warning':d.capacity===0?'info':'success'}/></TableCell>)}<TableCell>{p.overloaded?'Quá tải · ':''}{p.conflicts.length? p.conflicts.length+' trùng nghỉ · ':''}{p.unscheduled.length? p.unscheduled.length+' thiếu lịch':p.overloaded?'':'Không quá tải theo lịch đã lập'}</TableCell></TableRow>)}
        </TableBody></Table>
      </VStack></Card>
      {me && ['DIRECTOR','MANAGER'].includes(me.role) && <Card padding={4}><VStack gap={3}><Heading level={3}>Chuyển giao công việc</Heading><Text color="secondary">Ưu tiên người có đủ năng lực từng ngày theo lịch dự kiến; chỉ đề xuất chắc chắn nếu có đủ dữ liệu. Quản lý xác nhận trước khi giao lại.</Text>
        <Selector label="Công việc" value={selected} onChange={v=>{setSelected(v);setRecipient('');}} options={data.tasks.map(t=>({value:t.id,label:`${t.title} · ${t.assigneeName}`}))}/>
        {task && <Selector label="Người nhận (ưu tiên năng lực còn lại)" value={recipient} onChange={setRecipient} options={candidates.map(p=>({value:p.userId,label:`${p.name} · ${p.fits?'Phù hợp lịch':'Cần kiểm tra'} · còn ${Math.round((p.capacityHours-p.plannedHours)*10)/10}h`}))}/>}
        <Button label="Xác nhận chuyển giao" variant="primary" isDisabled={!recipient||!task||busy} onClick={transfer}/>
      </VStack></Card>}
      <Text color="secondary" size="sm">Dữ liệu lúc {new Date(data.generatedAt).toLocaleTimeString('vi-VN')}. Tự làm mới mỗi 15 giây.</Text>
    </>}
  </VStack>;
}
