'use client';

import * as React from 'react';
import { FileText, Plus, Save, Trash2, Upload } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { HrmContractType, MeResponse } from '@qsystem/contracts';
import { DetailDrawer, EmptyState, LoadingSkeleton, toast } from '../ui';
import {
  addHrmDocument,
  createHrmContract,
  deleteHrmDocument,
  formatVnd,
  getHrmEmployeeDetail,
  HRM_CONTRACT_STATUS_LABELS,
  HRM_CONTRACT_TYPE_LABELS,
  updateHrmContractStatus,
  updateHrmEmployeeProfile,
  type HrmEmployeeDetail,
} from '../../lib/adapters/hrm.adapter';
import { uploadSocialMediaFile } from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

export interface HrmEmployeeProfileDrawerProps {
  userId: string | null;
  me: MeResponse;
  onClose: () => void;
}

export function HrmEmployeeProfileDrawer({
  userId,
  me,
  onClose,
}: HrmEmployeeProfileDrawerProps) {
  const [detail, setDetail] = React.useState<HrmEmployeeDetail | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [tab, setTab] = React.useState<'info' | 'contracts' | 'docs'>('info');
  const [saving, setSaving] = React.useState(false);

  // Editable profile fields
  const [employeeCode, setEmployeeCode] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [birthDate, setBirthDate] = React.useState('');
  const [nationalId, setNationalId] = React.useState('');
  const [nationalIdIssuedPlace, setNationalIdIssuedPlace] = React.useState('');
  const [taxCode, setTaxCode] = React.useState('');
  const [socialInsuranceNo, setSocialInsuranceNo] = React.useState('');
  const [bankName, setBankName] = React.useState('');
  const [bankAccount, setBankAccount] = React.useState('');
  const [bankBranch, setBankBranch] = React.useState('');
  const [currentAddress, setCurrentAddress] = React.useState('');
  const [emergencyContactName, setEmergencyContactName] = React.useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = React.useState('');
  const [dependentsCount, setDependentsCount] = React.useState('0');

  // New contract form
  const [showNewContract, setShowNewContract] = React.useState(false);
  const [contractNo, setContractNo] = React.useState('');
  const [contractType, setContractType] = React.useState<HrmContractType>('FIXED_TERM');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [baseSalaryVnd, setBaseSalaryVnd] = React.useState('15000000');
  const [allowanceVnd, setAllowanceVnd] = React.useState('0');

  // New document upload
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [docTitle, setDocTitle] = React.useState('');
  const [uploadingDoc, setUploadingDoc] = React.useState(false);

  const canManage = me.role === 'DIRECTOR' || me.role === 'MANAGER';

  const loadDetail = React.useCallback((id: string) => {
    setLoading(true);
    void getHrmEmployeeDetail(id)
      .then((res) => {
        setDetail(res);
        setEmployeeCode(res.profile.employeeCode ?? '');
        setPhone(res.profile.phone ?? '');
        setBirthDate(res.birthDate ?? '');
        setNationalId(res.profile.nationalId ?? '');
        setNationalIdIssuedPlace(res.profile.nationalIdIssuedPlace ?? '');
        setTaxCode(res.profile.taxCode ?? '');
        setSocialInsuranceNo(res.profile.socialInsuranceNo ?? '');
        setBankName(res.profile.bankName ?? '');
        setBankAccount(res.profile.bankAccount ?? '');
        setBankBranch(res.profile.bankBranch ?? '');
        setCurrentAddress(res.profile.currentAddress ?? '');
        setEmergencyContactName(res.profile.emergencyContactName ?? '');
        setEmergencyContactPhone(res.profile.emergencyContactPhone ?? '');
        setDependentsCount(String(res.profile.dependentsCount ?? 0));
      })
      .catch((err) => {
        toast.error(errMsg(err));
      })
      .finally(() => setLoading(false));
  }, []);

  React.useEffect(() => {
    if (!userId) {
      setDetail(null);
      return;
    }
    setTab('info');
    loadDetail(userId);
  }, [userId, loadDetail]);

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!userId || saving) return;
    setSaving(true);
    try {
      const payload = canManage
        ? {
            employeeCode: employeeCode.trim() || null,
            phone: phone.trim() || null,
            birthDate: birthDate.trim() || null,
            nationalId: nationalId.trim() || null,
            nationalIdIssuedPlace: nationalIdIssuedPlace.trim() || null,
            taxCode: taxCode.trim() || null,
            socialInsuranceNo: socialInsuranceNo.trim() || null,
            bankName: bankName.trim() || null,
            bankAccount: bankAccount.trim() || null,
            bankBranch: bankBranch.trim() || null,
            currentAddress: currentAddress.trim() || null,
            emergencyContactName: emergencyContactName.trim() || null,
            emergencyContactPhone: emergencyContactPhone.trim() || null,
            dependentsCount: Math.max(0, Number(dependentsCount) || 0),
          }
        : {
            phone: phone.trim() || null,
            currentAddress: currentAddress.trim() || null,
            emergencyContactName: emergencyContactName.trim() || null,
            emergencyContactPhone: emergencyContactPhone.trim() || null,
          };

      const updated = await updateHrmEmployeeProfile(userId, payload);
      setDetail(updated);
      toast.success('Đã cập nhật hồ sơ nhân sự');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateContract(event: React.FormEvent) {
    event.preventDefault();
    if (!userId || !contractNo.trim() || !startDate) return;
    try {
      const created = await createHrmContract(userId, {
        contractNo: contractNo.trim(),
        type: contractType,
        startDate,
        endDate: endDate.trim() || null,
        baseSalaryVnd: Number(baseSalaryVnd) || 0,
        allowanceVnd: Number(allowanceVnd) || 0,
      });
      setDetail((cur) => (cur ? { ...cur, contracts: [created, ...cur.contracts] } : cur));
      setContractNo('');
      setStartDate('');
      setEndDate('');
      setShowNewContract(false);
      toast.success('Đã thêm hợp đồng lao động');
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleUploadDoc(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !userId) return;
    setUploadingDoc(true);
    try {
      const uploaded = await uploadSocialMediaFile(file);
      const doc = await addHrmDocument(userId, {
        title: docTitle.trim() || file.name,
        category: 'OTHER',
        fileUrl: uploaded.url,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
      });
      setDetail((cur) => (cur ? { ...cur, documents: [doc, ...cur.documents] } : cur));
      setDocTitle('');
      toast.success('Đã tải lên tài liệu nhân sự');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUploadingDoc(false);
    }
  }

  return (
    <DetailDrawer
      open={Boolean(userId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={detail ? `Hồ sơ nhân sự · ${detail.name}` : 'Hồ sơ nhân sự'}
      subtitle={detail ? `${detail.departmentName ?? 'Chưa phân phòng ban'} · ${detail.email}` : undefined}
    >
      {loading ? (
        <LoadingSkeleton rows={5} label="Đang tải hồ sơ nhân sự" />
      ) : !detail ? (
        <EmptyState inline title="Không tìm thấy hồ sơ nhân sự" />
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <TabList
            value={tab}
            onChange={(val) => setTab(val as 'info' | 'contracts' | 'docs')}
            size="sm"
            aria-label="Mục hồ sơ nhân sự"
          >
            <Tab id="hrm-tab-info" value="info" label="Thông tin & Ngân hàng" />
            <Tab id="hrm-tab-contracts" value="contracts" label={`Hợp đồng (${detail.contracts.length})`} />
            <Tab id="hrm-tab-docs" value="docs" label={`Tài liệu (${detail.documents.length})`} />
          </TabList>

          {tab === 'info' ? (
            <form onSubmit={handleSaveProfile} style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 10 }}>
                <TextInput
                  type="text"
                  size="sm"
                  label="Mã nhân viên"
                  value={employeeCode}
                  onChange={setEmployeeCode}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Số điện thoại"
                  value={phone}
                  onChange={setPhone}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Ngày sinh (YYYY-MM-DD)"
                  placeholder="1996-05-15"
                  value={birthDate}
                  onChange={setBirthDate}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Số người phụ thuộc"
                  value={dependentsCount}
                  onChange={setDependentsCount}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Số CCCD / CMND"
                  value={nationalId}
                  onChange={setNationalId}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Nơi cấp CCCD"
                  value={nationalIdIssuedPlace}
                  onChange={setNationalIdIssuedPlace}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Mã số thuế TNCN"
                  value={taxCode}
                  onChange={setTaxCode}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Số sổ BHXH"
                  value={socialInsuranceNo}
                  onChange={setSocialInsuranceNo}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Ngân hàng"
                  value={bankName}
                  onChange={setBankName}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Số tài khoản"
                  value={bankAccount}
                  onChange={setBankAccount}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Chi nhánh"
                  value={bankBranch}
                  onChange={setBankBranch}
                  isDisabled={!canManage}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Chỗ ở hiện tại"
                  value={currentAddress}
                  onChange={setCurrentAddress}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="Liên hệ khẩn cấp"
                  value={emergencyContactName}
                  onChange={setEmergencyContactName}
                />
                <TextInput
                  type="text"
                  size="sm"
                  label="SĐT khẩn cấp"
                  value={emergencyContactPhone}
                  onChange={setEmergencyContactPhone}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  label={saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
                  icon={<Save size={14} />}
                  isDisabled={saving}
                />
              </div>
            </form>
          ) : tab === 'contracts' ? (
            <div style={{ display: 'grid', gap: 10 }}>
              {canManage ? (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    variant="primary"
                    size="sm"
                    label={showNewContract ? 'Đóng' : 'Thêm hợp đồng'}
                    icon={<Plus size={14} />}
                    onClick={() => setShowNewContract((v) => !v)}
                  />
                </div>
              ) : null}

              {showNewContract && canManage ? (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <form onSubmit={handleCreateContract} style={{ display: 'grid', gap: 8 }}>
                    <TextInput
                      type="text"
                      size="sm"
                      label="Số hợp đồng"
                      placeholder="HĐLĐ-2026/001"
                      value={contractNo}
                      onChange={setContractNo}
                    />
                    <label style={{ display: 'grid', gap: 4 }}>
                      <Text as="span" size="sm" weight="medium">
                        Loại hợp đồng (Luật LĐ VN)
                      </Text>
                      <select
                        value={contractType}
                        onChange={(e) => setContractType(e.target.value as HrmContractType)}
                        className="qhrm-field-control"
                      >
                        <option value="PROBATION">Thử việc</option>
                        <option value="FIXED_TERM">Xác định thời hạn</option>
                        <option value="INDEFINITE">Không xác định thời hạn</option>
                        <option value="SEASONAL">Thời vụ / Cộng tác viên</option>
                      </select>
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(140px, 100%), 1fr))', gap: 8 }}>
                      <TextInput
                        type="text"
                        size="sm"
                        label="Ngày bắt đầu (YYYY-MM-DD)"
                        placeholder="2026-12-01"
                        value={startDate}
                        onChange={setStartDate}
                      />
                      <TextInput
                        type="text"
                        size="sm"
                        label="Ngày kết thúc (tùy chọn)"
                        placeholder="2027-12-01"
                        value={endDate}
                        onChange={setEndDate}
                      />
                      <TextInput
                        type="text"
                        size="sm"
                        label="Lương cơ bản (VNĐ)"
                        value={baseSalaryVnd}
                        onChange={setBaseSalaryVnd}
                      />
                      <TextInput
                        type="text"
                        size="sm"
                        label="Phụ cấp (VNĐ)"
                        value={allowanceVnd}
                        onChange={setAllowanceVnd}
                      />
                    </div>
                    <Button type="submit" variant="primary" size="sm" label="Lưu hợp đồng" />
                  </form>
                </div>
              ) : null}

              {detail.contracts.length === 0 ? (
                <EmptyState inline title="Chưa có hợp đồng lao động nào" />
              ) : (
                detail.contracts.map((c) => (
                  <div key={c.id} className="qhrm-drawer-section">
                    <div style={{ display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <Heading level={4}>{c.contractNo}</Heading>
                        <Badge
                          variant={c.status === 'ACTIVE' ? 'success' : 'neutral'}
                          label={HRM_CONTRACT_STATUS_LABELS[c.status]}
                        />
                      </div>
                      <Text as="p" size="sm" color="secondary">
                        {HRM_CONTRACT_TYPE_LABELS[c.type]} · Từ {c.startDate}
                        {c.endDate ? ` đến ${c.endDate}` : ' (Không thời hạn)'}
                      </Text>
                      <Text as="p" size="sm" weight="medium">
                        Lương cơ bản: {formatVnd(c.baseSalaryVnd)} · Phụ cấp: {formatVnd(c.allowanceVnd)}
                      </Text>
                      {canManage && c.status === 'ACTIVE' ? (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button
                            variant="ghost"
                            size="sm"
                            label="Chấm dứt hợp đồng"
                            onClick={() => {
                              void updateHrmContractStatus(c.id, 'TERMINATED').then((updated) => {
                                setDetail((cur) =>
                                  cur
                                    ? {
                                        ...cur,
                                        contracts: cur.contracts.map((x) => (x.id === c.id ? updated : x)),
                                      }
                                    : cur,
                                );
                                toast.success('Đã cập nhật trạng thái hợp đồng');
                              });
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {canManage ? (
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <TextInput
                    type="text"
                    size="sm"
                    label="Tên tài liệu"
                    placeholder="Ví dụ: Bản scan CCCD, Bằng đại học"
                    value={docTitle}
                    onChange={setDocTitle}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    aria-label="Chọn tệp tài liệu nhân sự"
                    onChange={handleUploadDoc}
                    style={{ display: 'none' }}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    label={uploadingDoc ? 'Đang tải...' : 'Tải tài liệu'}
                    icon={<Upload size={14} aria-hidden="true" />}
                    isDisabled={uploadingDoc}
                    onClick={() => fileInputRef.current?.click()}
                  />
                </div>
              ) : null}

              {detail.documents.length === 0 ? (
                <EmptyState inline title="Chưa có tài liệu đính kèm" />
              ) : (
                detail.documents.map((doc) => (
                  <div
                    key={doc.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'inherit', textDecoration: 'none' }}
                      >
                        <FileText size={15} aria-hidden="true" />
                        <Text as="span" size="sm" weight="medium">
                          {doc.title}
                        </Text>
                      </a>
                      {canManage ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label="Xóa"
                          icon={<Trash2 size={14} aria-hidden="true" />}
                          onClick={() => {
                            void deleteHrmDocument(doc.id).then(() => {
                              setDetail((cur) =>
                                cur
                                  ? { ...cur, documents: cur.documents.filter((d) => d.id !== doc.id) }
                                  : cur,
                              );
                              toast.success('Đã xóa tài liệu');
                            });
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </DetailDrawer>
  );
}
