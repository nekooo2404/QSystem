import { describe,expect,it } from 'vitest';
import { calculateWorkload,workingDays,type ScheduledTask } from '../src/modules/task/domain/workload.rules';
const user={id:'u',name:'Nhân viên',status:'ACTIVE'};
const task:ScheduledTask={id:'a',title:'Lập kế hoạch',assigneeId:'u',startDate:'2026-12-07',dueDate:'2026-12-11',estimatedHours:40,status:'Đang làm'};
describe('Workload computation',()=>{
  it('allocates effort over weekdays, ignores weekends and completed tasks',()=>{
    expect(workingDays('2026-12-07','2026-12-13')).toHaveLength(5);
    const [row]=calculateWorkload([user],[task,{...task,id:'done',status:'Hoàn thành'}],[],'2026-12-07','2026-12-13');
    expect(row.plannedHours).toBe(40);expect(row.capacityHours).toBe(40);expect(row.overloaded).toBe(false);
  });
  it('flags overload and approved leave collision, without silently assuming missing estimates',()=>{
    const [row]=calculateWorkload([user],[task,{...task,id:'b',estimatedHours:10},{...task,id:'unknown',estimatedHours:null}], [{userId:'u',fromDate:'2026-12-09',toDate:'2026-12-09'}],'2026-12-07','2026-12-11');
    expect(row.overloaded).toBe(true);expect(row.capacityHours).toBe(32);expect(row.conflicts).toEqual(['a','b']);expect(row.unscheduled).toEqual(['unknown']);
  });
  it('shows zero capacity for inactive employee',()=>{
    const [row]=calculateWorkload([{...user,status:'DEACTIVATED'}],[task],[],'2026-12-07','2026-12-11');
    expect(row.capacityHours).toBe(0);expect(row.overloaded).toBe(true);
  });
});
