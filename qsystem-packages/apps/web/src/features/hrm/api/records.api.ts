import { apiFetch } from '../../../lib/api/client';
export interface HrmRecordsSnapshot {
  generatedAt: string;
  insuranceAlerts: {userId:string;userName:string;due:string;expired:boolean}[];
  users: {id:string;name:string;status:string;jobTitle:string|null;department:{name:string}|null;hrmDocuments:{id:string;title:string}[]}[];
  contracts: {id:string;userId:string;userName:string;contractNo:string;type:string;status:string;displayStatus:string;startDate:string;endDate:string|null;createdById:string;approvedById:string|null;alert:string|null;signedAt:string|null}[];
  decisions: {id:string;userId:string;userName:string;code:string;type:string;title:string;effectiveDate:string;status:string;createdById:string;approvedById:string|null;version:number;jobTitle:string|null;departmentId:string|null;notes:string|null}[];
}
export const fetchHrmRecords = () => apiFetch<HrmRecordsSnapshot>('/api/org/hrm/records');
export const changeHrmRecord = (path:string,body:unknown,method='PATCH')=>apiFetch(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
