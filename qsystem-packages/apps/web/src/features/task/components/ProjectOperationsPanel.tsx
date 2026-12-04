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
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table, TableHeader, TableHeaderCell, TableRow, TableBody, TableCell } from '@astryxdesign/core/Table';
import { Badge } from '@astryxdesign/core/Badge';
import { useSession } from '../../../lib/auth/session-context';
import { ErrorState, LoadingSkeleton, toast } from '../../../components/ui';
import { getLocalDateIso, addLocalDaysIso } from '../../../lib/date';
import { loadProjectOperations, mutateOperation, type OperationsSnapshot, type ScheduledTask } from '../api/operations.api';
import { TaskWorkflowCanvas } from './TaskWorkflowCanvas';
import { apiFetch } from '../../../lib/api/client';

const money = (n: number) => n.toLocaleString('vi-VN') + ' đ';
const methodOptions = [{ value: 'WATERFALL', label: 'Waterfall · Tuần tự' }, { value: 'AGILE', label: 'Agile · Sprint' }, { value: 'HYBRID', label: 'Kết hợp' }];
const materialStatus: Record<string, string> = { SUBMITTED: 'Chờ duyệt', APPROVED: 'Đã duyệt', CONVERTED: 'Đã đặt mua', REJECTED: 'Từ chối', DRAFT: 'Nháp' };
const voucherStatus: Record<string, string> = { DRAFT: 'Nháp', APPROVED: 'Đã duyệt', POSTED: 'Đã ghi sổ', CANCELLED: 'Đã hủy' };

export function ProjectOperationsPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { me } = useSession();
  const [data, setData] = React.useState<OperationsSnapshot | null>(null);
  const [error, setError] = React.useState(false);
  const [tab, setTab] = React.useState('tasks');
  const [busy, setBusy] = React.useState(false);
  const [milestone, setMilestone] = React.useState('');
  const [date, setDate] = React.useState(getLocalDateIso());
  const [budget, setBudget] = React.useState('');
  const [editing, setEditing] = React.useState<ScheduledTask | null>(null);
  const [start, setStart] = React.useState('');
  const [due, setDue] = React.useState('');
  const [hours, setHours] = React.useState('');
  const [packageId, setPackageId] = React.useState('');
  const [stageName,setStageName] = React.useState('');
  const [stageManager,setStageManager] = React.useState('');
  const [managers,setManagers] = React.useState<{id:string;name:string;role:string}[]>([]);
  const [review,setReview] = React.useState<{id:string;items:OperationsSnapshot['materials'][number]['items']} | null>(null);
  const [ganttFrom, setGanttFrom] = React.useState(getLocalDateIso());
  const [materialId, setMaterialId] = React.useState('');
  const [materialName, setMaterialName] = React.useState('');
  const [quantity, setQuantity] = React.useState('1');
  const [cost, setCost] = React.useState('0');
  const [description, setDescription] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [voucherType, setVoucherType] = React.useState('PAYMENT');
  const [expenseTask, setExpenseTask] = React.useState('');
  const [catalog, setCatalog] = React.useState<{ id: string; name: string; sku: string }[]>([]);
  const reload = React.useCallback(async () => {
    try { const next = await loadProjectOperations(id); setData(next); setError(false); }
    catch { setError(true); }
  }, [id]);
  React.useEffect(() => { setData(null); void reload(); const timer = window.setInterval(reload, 15000); return () => window.clearInterval(timer); }, [reload]);
  React.useEffect(() => {
    if (tab !== 'materials') return;
    let active = true;
    apiFetch<{ items: { id: string; name: string; sku: string }[] }>('/api/v1/supply/purchase-catalog').then(r => { if (active) setCatalog(r.items); }).catch(() => {});
    return () => { active = false; };
  }, [tab]);
  React.useEffect(() => {
    if(tab!=='plan'||me?.role!=='DIRECTOR')return;
    apiFetch<{id:string;name:string;role:string}[]>('/api/org/users').then(users=>setManagers(users.filter(u=>u.role==='MANAGER'))).catch(()=>setManagers([]));
  },[tab,me?.role]);
  async function mutate(path: string, body: unknown, method = 'PATCH') {
    if (busy) return false;
    setBusy(true);
    try { await mutateOperation(path, body, method); await reload(); onChanged(); toast.success('Đã lưu thay đổi'); return true; }
    catch { toast.error('Không lưu được. Kiểm tra dữ liệu, quyền truy cập hoặc tải lại.'); return false; }
    finally { setBusy(false); }
  }
  if (error && !data) return <ErrorState title="Không tải được dự án" onRetry={reload}/>;
  if (!data) return <LoadingSkeleton rows={5} label="Đang tải dữ liệu dự án"/>;
  const { project, tasks, canManage, finance } = data;
  const patchPlan = (fields: Record<string, unknown>) => mutate(`/api/org/projects/${id}`, { ...fields, version: project.version });
  const canSchedule = me?.role === 'DIRECTOR' || me?.role === 'MANAGER';
  const dates = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(ganttFrom) + i * 86400000).toISOString().slice(0,10));
  const completed = tasks.filter(t => t.status === 'Hoàn thành').length;
  const overdue = tasks.filter(t => t.status !== 'Hoàn thành' && t.dueDate < getLocalDateIso()).length;
  return <VStack gap={4}>
    <HStack gap={3} wrap="wrap" vAlign="center" hAlign="between">
      <Text weight="semibold">{completed}/{tasks.length} việc hoàn thành · {overdue} quá hạn</Text>
      <Text color="secondary" size="sm">Cập nhật {new Date(data.generatedAt).toLocaleTimeString('vi-VN')}</Text>
      <Button size="sm" variant="secondary" label="Làm mới" onClick={reload}/>
    </HStack>
    <TabList value={tab} onChange={setTab} size="sm" hasDivider>
      <Tab value="tasks" label="Danh sách"/><Tab value="kanban" label="Kanban"/><Tab value="gantt" label="Gantt"/>
      <Tab value="workflow" label="Workflow"/>
      <Tab value="plan" label="Giai đoạn & mốc"/><Tab value="materials" label="Vật tư"/>
      {finance ? <Tab value="finance" label="Tài chính"/> : null}
    </TabList>
    {tab === 'workflow' && <TaskWorkflowCanvas projectId={id} embedded onWorkflowChanged={() => { void reload(); onChanged(); }}/>}
    {tab === 'tasks' && <VStack gap={3}>
      <Table><TableHeader><TableRow isHeaderRow>{['Công việc','Người thực hiện','Hạn chót','Giờ dự kiến','Trạng thái','Lịch'].map(t => <TableHeaderCell key={t}>{t}</TableHeaderCell>)}</TableRow></TableHeader>
        <TableBody>{tasks.map(t => <TableRow key={t.id}>
          <TableCell>{t.title}</TableCell><TableCell>{t.assigneeName}</TableCell><TableCell>{t.dueDate}</TableCell><TableCell>{t.estimatedHours ?? 'Chưa lập'}</TableCell><TableCell>{t.status}</TableCell><TableCell>{canSchedule && <Button size="sm" variant="ghost" label="Lập lịch" onClick={() => { setEditing(t); setStart(t.startDate ?? getLocalDateIso()); setDue(t.dueDate); setHours(String(t.estimatedHours ?? '')); setPackageId(t.workPackageId ?? ''); }}/>}</TableCell>
        </TableRow>)}</TableBody></Table>
      {!tasks.length && <Text color="secondary">Chưa có công việc. Tạo việc và chọn dự án trong phân hệ Công việc.</Text>}
      {editing && <Card padding={3}><VStack gap={3}>
        <Heading level={3}>Lập lịch: {editing.title}</Heading><HStack gap={2} wrap="wrap">
          <TextInput label="Ngày bắt đầu (YYYY-MM-DD)" value={start} onChange={setStart}/><TextInput label="Hạn chót (YYYY-MM-DD)" value={due} onChange={setDue}/><TextInput label="Số giờ ước tính" value={hours} onChange={setHours}/>
          <Selector label="Giai đoạn" value={packageId || '__none__'} onChange={v => setPackageId(v === '__none__' ? '' : v)} options={[{ value: '__none__', label: 'Chưa phân giai đoạn' }, ...project.workPackages.map(p => ({ value: p.id, label: p.name }))]}/>
        </HStack><HStack gap={2}><Button label="Lưu lịch" variant="primary" isDisabled={busy || !start || !due || !Number(hours)} onClick={() => void mutate(`/api/org/tasks/${editing.id}`, { startDate: start, dueDate: due, estimatedHours: Number(hours), workPackageId: packageId || null, version: editing.version }).then(ok => {if(ok)setEditing(null);})}/><Button label="Hủy" variant="secondary" onClick={() => setEditing(null)}/></HStack>
      </VStack></Card>}
    </VStack>}
    {tab === 'kanban' && <HStack gap={4} wrap="wrap" vAlign="start">{['Cần làm','Đang làm','Chờ duyệt','Hoàn thành'].map(status=><VStack key={status} gap={2}><Heading level={3}>{status} · {tasks.filter(t=>t.status===status).length}</Heading>{tasks.filter(t=>t.status===status).map(t=><Card key={t.id} padding={2}><VStack gap={2}><Text weight="semibold">{t.title}</Text><Text size="sm" color="secondary">{t.assigneeName} · {t.dueDate}</Text>{(canSchedule||t.assigneeId===me?.id)&&<Selector label="Chuyển trạng thái" value={t.status} isDisabled={busy} onChange={next=>void mutate(`/api/org/tasks/${t.id}`,{status:next,version:t.version})} options={['Cần làm','Đang làm','Chờ duyệt','Hoàn thành'].map(value=>({value,label:value}))}/>}</VStack></Card>)}</VStack>)}</HStack>}
    {tab === 'gantt' && <VStack gap={2}>
      <HStack gap={2} wrap="wrap"><TextInput label="Bắt đầu khung 14 ngày (YYYY-MM-DD)" value={ganttFrom} onChange={v => { if (/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))) setGanttFrom(v); }}/><Button variant="secondary" label="Hôm nay" onClick={() => setGanttFrom(getLocalDateIso())}/><Button variant="secondary" label="14 ngày tới" onClick={() => setGanttFrom(addLocalDaysIso(14, new Date(ganttFrom+'T12:00:00Z')))}/></HStack>
      <Table><TableHeader><TableRow isHeaderRow><TableHeaderCell>Công việc</TableHeaderCell>{dates.map(d => <TableHeaderCell key={d}>{d.slice(8)}/{d.slice(5,7)}</TableHeaderCell>)}</TableRow></TableHeader><TableBody>{tasks.map(t => <TableRow key={t.id}><TableCell>{t.title}</TableCell>{dates.map(d => <TableCell key={d}>{t.startDate && d >= t.startDate && d <= t.dueDate ? <Badge label={d === t.dueDate ? 'Hạn' : '—'} variant={t.status === 'Hoàn thành' ? 'success' : 'info'}/> : '·'}</TableCell>)}</TableRow>)}</TableBody></Table>
      <Text color="secondary" size="sm">Công việc chưa có ngày bắt đầu không hiển thị thanh lịch. Lập lịch tại tab Công việc.</Text>
    </VStack>}
    {tab === 'plan' && <VStack gap={3}>
      <HStack gap={2} wrap="wrap"><Selector label="Mô hình quản lý" value={project.methodology} options={methodOptions} isDisabled={!canManage || busy} onChange={methodology => void patchPlan({ methodology })}/>{canManage && <Button variant="secondary" label={project.archived ? 'Khôi phục' : 'Lưu trữ dự án'} isDisabled={busy} onClick={() => void patchPlan({ archived: !project.archived })}/>}</HStack>
      <Heading level={3}>Giai đoạn / Sprint</Heading>
      {project.workPackages.map(p => <Text key={p.id}>{p.name} · {tasks.filter(t=>t.workPackageId === p.id && t.status === 'Hoàn thành').length}/{tasks.filter(t=>t.workPackageId === p.id).length} việc hoàn thành</Text>)}
      {me?.role==='DIRECTOR'&&<HStack gap={2} wrap="wrap"><TextInput label="Tên giai đoạn / Sprint" value={stageName} onChange={setStageName}/><Selector label="Quản lý phụ trách" value={stageManager} onChange={setStageManager} options={managers.map(u=>({value:u.id,label:u.name}))}/><TextInput label="Hạn dự kiến (YYYY-MM-DD)" value={date} onChange={setDate}/><Button label="Tạo giai đoạn" variant="secondary" isDisabled={busy||!stageName.trim()||!stageManager} onClick={()=>void mutate('/api/org/work-packages',{projectId:id,name:stageName,managerId:stageManager,dueDate:date},'POST').then(ok=>{if(ok)setStageName('');})}/></HStack>}
      <Heading level={3}>Cột mốc</Heading>
      <Table><TableHeader><TableRow isHeaderRow><TableHeaderCell>Cột mốc</TableHeaderCell><TableHeaderCell>Hạn</TableHeaderCell><TableHeaderCell>Trạng thái</TableHeaderCell></TableRow></TableHeader><TableBody>{project.milestones.map(m => <TableRow key={m.id}><TableCell>{m.title}</TableCell><TableCell>{m.due}</TableCell><TableCell>{canManage ? <Button size="sm" variant="secondary" label={m.done ? 'Đã xong · Mở lại' : 'Đánh dấu xong'} isDisabled={busy} onClick={() => void patchPlan({ milestones: project.milestones.map(row => row.id === m.id ? { ...row, done: !row.done } : row) })}/> : m.done ? 'Hoàn thành' : 'Chưa hoàn thành'}</TableCell></TableRow>)}</TableBody></Table>
      {canManage && <HStack gap={2} wrap="wrap"><TextInput label="Cột mốc mới" value={milestone} onChange={setMilestone}/><TextInput label="Ngày dự kiến (YYYY-MM-DD)" value={date} onChange={setDate}/><Button label="Thêm cột mốc" variant="primary" isDisabled={!milestone.trim() || busy} onClick={() => void patchPlan({ milestones: [...project.milestones, { id: crypto.randomUUID(), title: milestone, due: date, done: false }] }).then(ok=>{if(ok)setMilestone('');})}/></HStack>}
    </VStack>}
    {tab === 'materials' && <VStack gap={3}>
      <Heading level={3}>Đề xuất vật tư</Heading>
      <HStack gap={2} wrap="wrap">{catalog.length > 0 ? <Selector label="Vật tư" value={materialId} options={catalog.map(p=>({value:p.id,label:p.sku+' · '+p.name}))} onChange={v=>{setMaterialId(v);setMaterialName(catalog.find(p=>p.id===v)?.name??'');}}/> : <Text color="secondary">Chưa tải được danh mục vật tư. Tạo vật tư trong QSupply.</Text>}<TextInput label="Tên vật tư" value={materialName} onChange={setMaterialName}/><TextInput label="Số lượng" value={quantity} onChange={setQuantity}/><TextInput label="Đơn giá dự kiến (đ)" value={cost} onChange={setCost}/><Button variant="primary" label="Gửi đề xuất" isDisabled={busy || !catalog.some(p=>p.id===materialId) || !materialName || Number(quantity)<=0} onClick={() => void mutate('/api/v1/supply/purchase-requests',{projectId:id,title:materialName,items:[{productId:materialId,name:materialName,quantity:Number(quantity),unitCostVnd:Number(cost)}]},'POST')}/></HStack>
      <Table><TableHeader><TableRow isHeaderRow>{['Mã','Vật tư','Dự toán','Trạng thái','Thao tác'].map(t=><TableHeaderCell key={t}>{t}</TableHeaderCell>)}</TableRow></TableHeader><TableBody>{data.materials.map(m=><TableRow key={m.id}><TableCell>{m.code}</TableCell><TableCell><VStack gap={1}><Text>{m.title}</Text>{m.items.map((line,i)=><Text key={i} size="sm" color="secondary">{line.name} × {line.quantity}</Text>)}</VStack></TableCell><TableCell>{money(m.estimatedVnd)}</TableCell><TableCell>{m.purchaseOrders.some(po=>po.status==='RECEIVED')?'Đã nhận':materialStatus[m.status]??'Không xác định'}</TableCell><TableCell>{me && ['DIRECTOR','MANAGER','BUYER'].includes(me.role) && m.requesterId!==me.id && m.status==='SUBMITTED' && <HStack gap={1} wrap="wrap"><Button label="Duyệt" variant="secondary" size="sm" isDisabled={busy} onClick={()=>void mutate(`/api/v1/supply/purchase-requests/${m.id}/approve`,{},'POST')}/><Button label="Chỉnh & duyệt" variant="ghost" size="sm" onClick={()=>setReview({id:m.id,items:m.items.map(line=>({...line}))})}/><Button label="Từ chối" variant="ghost" size="sm" isDisabled={busy} onClick={()=>void mutate(`/api/v1/supply/purchase-requests/${m.id}/approve`,{action:'REJECT'},'POST')}/></HStack>}</TableCell></TableRow>)}</TableBody></Table>
      {review&&<Card padding={3}><VStack gap={2}><Heading level={3}>Điều chỉnh trước khi duyệt</Heading>{review.items.map((line,i)=><HStack key={i} gap={2} wrap="wrap"><Text>{line.name}</Text><TextInput label="Số lượng" value={String(line.quantity)} onChange={value=>setReview({...review,items:review.items.map((l,j)=>j===i?{...l,quantity:Number(value)}:l)})}/><TextInput label="Đơn giá (đ)" value={String(line.unitCostVnd)} onChange={value=>setReview({...review,items:review.items.map((l,j)=>j===i?{...l,unitCostVnd:Number(value)}:l)})}/></HStack>)}<HStack gap={2}><Button label="Lưu và duyệt" variant="primary" isDisabled={busy||review.items.some(l=>!Number.isInteger(l.quantity)||l.quantity<=0||!Number.isSafeInteger(l.unitCostVnd)||l.unitCostVnd<0)} onClick={()=>void mutate(`/api/v1/supply/purchase-requests/${review.id}/approve`,{items:review.items},'POST').then(ok=>{if(ok)setReview(null);})}/><Button label="Hủy" variant="secondary" onClick={()=>setReview(null)}/></HStack></VStack></Card>}
      <Heading level={3}>Nhu cầu tổng hợp chưa đặt mua</Heading>
      <Table><TableHeader><TableRow isHeaderRow><TableHeaderCell>Vật tư</TableHeaderCell><TableHeaderCell>Số lượng</TableHeaderCell><TableHeaderCell>Dòng đề xuất</TableHeaderCell></TableRow></TableHeader><TableBody>{data.consolidatedMaterials.map(m=><TableRow key={m.productId}><TableCell>{m.name}</TableCell><TableCell>{m.quantity}</TableCell><TableCell>{m.requests}</TableCell></TableRow>)}</TableBody></Table>
    </VStack>}
    {tab === 'finance' && finance && <VStack gap={3}>
      <HStack gap={3} wrap="wrap">{[['Ngân sách',finance.budgetVnd],['Đã chi',finance.expenses],['Đã thu',finance.receipts],['Ngân sách còn lại',finance.remaining],['Dòng tiền ròng',finance.netCash]].map(([label,value])=><Card key={String(label)} padding={3}><Text color="secondary">{label}</Text><Heading level={3}>{money(Number(value))}</Heading></Card>)}</HStack>
      {canManage && <HStack gap={2} wrap="wrap"><TextInput label="Ngân sách (đ)" value={budget} onChange={setBudget} placeholder={String(finance.budgetVnd)}/><Button label="Lưu ngân sách" variant="secondary" isDisabled={busy || budget===''} onClick={()=>void patchPlan({budgetVnd:Number(budget)})}/></HStack>}
      {me && ['DIRECTOR','ACCOUNTANT'].includes(me.role) && <HStack gap={2} wrap="wrap"><Selector label="Loại phiếu" value={voucherType} onChange={setVoucherType} options={[{value:'PAYMENT',label:'Chi'},{value:'RECEIPT',label:'Thu'}]}/><TextInput label="Nội dung" value={description} onChange={setDescription}/><TextInput label="Số tiền (đ)" value={amount} onChange={setAmount}/><Selector label="Hạng mục" value={expenseTask||'__none__'} onChange={v=>setExpenseTask(v==='__none__'?'':v)} options={[{value:'__none__',label:'Chi phí dự án'},...tasks.map(t=>({value:t.id,label:t.title}))]}/><Button label="Tạo phiếu nháp" variant="primary" isDisabled={busy || Number(amount)<=0 || !description.trim()} onClick={()=>void mutate('/api/v1/finance/vouchers',{type:voucherType,description,amountVnd:Number(amount),projectId:id,taskId:expenseTask||undefined},'POST')}/></HStack>}
      <Table><TableHeader><TableRow isHeaderRow>{['Chứng từ','Nội dung','Loại','Số tiền','Trạng thái'].map(t=><TableHeaderCell key={t}>{t}</TableHeaderCell>)}</TableRow></TableHeader><TableBody>{finance.vouchers.map(v=><TableRow key={v.id}><TableCell>{v.code}</TableCell><TableCell>{v.description}</TableCell><TableCell>{v.type==='PAYMENT'?'Chi':'Thu'}</TableCell><TableCell>{money(v.amountVnd)}</TableCell><TableCell>{voucherStatus[v.status]??'Không xác định'}</TableCell></TableRow>)}</TableBody></Table>
      <Text size="sm" color="secondary">Chỉ chứng từ đã ghi sổ được tính vào dòng tiền; số liệu này không phải lợi nhuận kế toán dồn tích. Duyệt và ghi sổ tại QFinance.</Text>
    </VStack>}
  </VStack>;
}
