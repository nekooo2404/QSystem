'use client';

import * as React from 'react';
import { KeyRound, LogOut, Shield, Smartphone, Trash2, Settings } from 'lucide-react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { SsoApiError, ssoFetch, ssoPath, type SsoUserProfile } from '../../lib/sso-api';
import { ssoStyles } from '../../styles/sso.styles';

interface SessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  amr: string[];
  createdAt: string;
  isCurrent: boolean;
}

export default function AccountPage() {
  const [user, setUser] = React.useState<SsoUserProfile | null>(null);
  const [sessions, setSessions] = React.useState<SessionRow[]>([]);
  const [notice, setNotice] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');

  // MFA enrollment
  const [mfaSetup, setMfaSetup] = React.useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaConfirmCode, setMfaConfirmCode] = React.useState('');
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);

  const loadAccount = React.useCallback(async () => {
    try {
      const me = await ssoFetch<{ user: SsoUserProfile }>('/sso/account/me');
      setUser(me.user);
      const sess = await ssoFetch<{ items: SessionRow[] }>('/sso/account/sessions');
      setSessions(sess.items);
    } catch {
      window.location.replace(ssoPath('/login'));
    }
  }, []);

  React.useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await ssoFetch('/sso/account/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice({ type: 'success', message: 'Đã cập nhật mật khẩu SSO thành công.' });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof SsoApiError ? err.message : 'Đổi mật khẩu thất bại.',
      });
    }
  }

  async function startMfaEnroll() {
    setNotice(null);
    try {
      const res = await ssoFetch<{ secret: string; otpauthUri: string }>('/sso/account/mfa/enroll', {
        method: 'POST',
      });
      setMfaSetup(res);
      setRecoveryCodes([]);
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Lỗi khởi tạo MFA.' });
    }
  }

  async function confirmMfa(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await ssoFetch<{ enabled: true; recoveryCodes: string[] }>('/sso/account/mfa/confirm', {
        method: 'POST',
        body: JSON.stringify({ code: mfaConfirmCode }),
      });
      setRecoveryCodes(res.recoveryCodes);
      setMfaSetup(null);
      setMfaConfirmCode('');
      setNotice({ type: 'success', message: 'Đã bật xác thực 2 bước (TOTP). Hãy lưu mã khôi phục bên dưới.' });
      await loadAccount();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Mã TOTP không đúng.' });
    }
  }

  async function disableMfa() {
    setNotice(null);
    try {
      await ssoFetch('/sso/account/mfa', { method: 'DELETE' });
      setRecoveryCodes([]);
      setNotice({ type: 'success', message: 'Đã tắt xác thực 2 bước (TOTP).' });
      await loadAccount();
    } catch (err) {
      setNotice({ type: 'error', message: err instanceof SsoApiError ? err.message : 'Không thể tắt MFA.' });
    }
  }

  async function revokeSession(id: string) {
    await ssoFetch(`/sso/account/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAccount();
  }

  async function handleSingleLogout() {
    const res = await ssoFetch<{ redirectTo: string }>('/oauth/logout', { method: 'POST', body: '{}' });
    window.location.assign(res.redirectTo || ssoPath('/logout'));
  }

  if (!user) {
    return (
      <main {...stylex.props(ssoStyles.pageCenter)}>
        <Text color="secondary">Đang tải thông tin tài khoản SSO…</Text>
      </main>
    );
  }

  return (
    <main {...stylex.props(ssoStyles.shellContainer)}>
      <VStack gap={5} width="100%">
        <section {...stylex.props(ssoStyles.rowBetween)}>
          <VStack gap={1}>
            <Heading level={1}>Tài khoản QSystem SSO</Heading>
            <Text color="secondary">
              {user.name} · {user.email}
            </Text>
          </VStack>
          <HStack gap={2}>
            {user.isAdmin ? (
              <Button
                variant="secondary"
                icon={<Settings size={16} aria-hidden="true" />}
                label="Cổng quản trị SSO"
                onClick={() => window.location.assign(ssoPath('/admin'))}
              />
            ) : null}
            <Button
              variant="secondary"
              icon={<LogOut size={16} aria-hidden="true" />}
              label="Đăng xuất tất cả ứng dụng"
              onClick={handleSingleLogout}
            />
          </HStack>
        </section>

        {notice ? (
          <Banner
            status={notice.type === 'success' ? 'success' : 'error'}
            role="status"
            title={notice.message}
          />
        ) : null}

        <Card padding={5} elevation="low">
          <VStack gap={4} width="100%">
            <HStack gap={2} align="center">
              <Smartphone size={18} aria-hidden="true" />
              <Heading level={2}>Xác thực 2 bước (MFA TOTP)</Heading>
            </HStack>
            <Text color="secondary">
              Trạng thái hiện tại: <strong>{user.mfaEnabled ? 'Đang bật' : 'Chưa bật'}</strong>
            </Text>

            {!user.mfaEnabled && !mfaSetup ? (
              <Button
                variant="primary"
                icon={<Shield size={16} aria-hidden="true" />}
                label="Thiết lập Authenticator (TOTP)"
                onClick={startMfaEnroll}
              />
            ) : null}

            {mfaSetup ? (
              <form onSubmit={confirmMfa} {...stylex.props(ssoStyles.form)}>
                <Text type="supporting" color="secondary">
                  Nhập khóa bí mật sau vào Google Authenticator / Microsoft Authenticator rồi nhập mã 6 số để xác nhận:
                </Text>
                <pre {...stylex.props(ssoStyles.monoBox)}>
                  Secret: {mfaSetup.secret}
                  {'\n'}
                  URI: {mfaSetup.otpauthUri}
                </pre>
                <TextInput
                  id="mfa-confirm"
                  label="Mã xác nhận 6 chữ số"
                  placeholder="123456"
                  width="100%"
                  value={mfaConfirmCode}
                  onChange={(v) => setMfaConfirmCode(v)}
                />
                <HStack gap={2}>
                  <Button type="submit" variant="primary" label="Xác nhận bật MFA" />
                  <Button
                    type="button"
                    variant="secondary"
                    label="Hủy"
                    onClick={() => setMfaSetup(null)}
                  />
                </HStack>
              </form>
            ) : null}

            {user.mfaEnabled ? (
              <Button variant="secondary" label="Tắt MFA TOTP" onClick={disableMfa} />
            ) : null}

            {recoveryCodes.length > 0 ? (
              <pre {...stylex.props(ssoStyles.monoBox)}>
                Mã khôi phục (chỉ hiển thị 1 lần):{'\n'}
                {recoveryCodes.join('   ')}
              </pre>
            ) : null}
          </VStack>
        </Card>

        <Card padding={5} elevation="low">
          <VStack gap={4} width="100%">
            <HStack gap={2} align="center">
              <KeyRound size={18} aria-hidden="true" />
              <Heading level={2}>Đổi mật khẩu SSO</Heading>
            </HStack>
            <form onSubmit={handleChangePassword} {...stylex.props(ssoStyles.form)}>
              <TextInput
                id="cur-pw"
                type="password"
                label="Mật khẩu hiện tại"
                width="100%"
                value={currentPassword}
                onChange={(v) => setCurrentPassword(v)}
              />
              <TextInput
                id="new-pw"
                type="password"
                label="Mật khẩu mới (tối thiểu 8 ký tự)"
                width="100%"
                value={newPassword}
                onChange={(v) => setNewPassword(v)}
              />
              <Button type="submit" variant="primary" label="Cập nhật mật khẩu" />
            </form>
          </VStack>
        </Card>

        <Card padding={5} elevation="low">
          <VStack gap={4} width="100%">
            <Heading level={2}>Phiên đăng nhập đang hoạt động ({sessions.length})</Heading>
            <section {...stylex.props(ssoStyles.tableWrap)}>
              <table {...stylex.props(ssoStyles.table)}>
                <thead>
                  <tr>
                    <th {...stylex.props(ssoStyles.th)}>IP / Thiết bị</th>
                    <th {...stylex.props(ssoStyles.th)}>Phương thức</th>
                    <th {...stylex.props(ssoStyles.th)}>Thời gian tạo</th>
                    <th {...stylex.props(ssoStyles.th)}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td {...stylex.props(ssoStyles.td)}>
                        <strong>{s.ipAddress ?? '—'}</strong> {s.isCurrent ? '(Phiên hiện tại)' : ''}
                        <br />
                        <Text type="supporting" color="secondary">
                          {s.userAgent ?? 'Không rõ trình duyệt'}
                        </Text>
                      </td>
                      <td {...stylex.props(ssoStyles.td)}>{s.amr.join(', ')}</td>
                      <td {...stylex.props(ssoStyles.td)}>
                        {new Date(s.createdAt).toLocaleString('vi-VN')}
                      </td>
                      <td {...stylex.props(ssoStyles.td)}>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Trash2 size={14} aria-hidden="true" />}
                          label="Thu hồi"
                          onClick={() => revokeSession(s.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </VStack>
        </Card>
      </VStack>
    </main>
  );
}
