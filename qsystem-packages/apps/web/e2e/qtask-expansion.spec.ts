import { expect, test } from '@playwright/test';
import { installApiMocks } from './fixtures/mock-api';

test.describe('QTask Expansion (Kanban, Checklist, Dependencies Soft-Guard, Tags, Recurrence)', () => {
  test('switches to 4-column Kanban, opens drawer checklist & soft-guard confirm, manages tags, and creates recurring task', async ({
    page,
  }) => {
    await installApiMocks(page, { role: 'DIRECTOR' });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tất cả công việc' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Rà soát quy trình vận hành quý IV', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Bị chặn (1)').first()).toBeVisible();

    // 1. Switch to 4-column Kanban board
    await page.getByRole('radio', { name: 'Kanban' }).click();
    await expect(page.getByRole('heading', { name: 'Cần làm' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Đang làm' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chờ duyệt' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hoàn thành' })).toBeVisible();

    // 2. Open blocked task drawer -> add checklist item & trigger Soft-Guard dialog on Hoàn thành
    await page
      .getByRole('button', { name: 'Rà soát quy trình vận hành quý IV', exact: true })
      .click();
    const drawer = page.getByRole('region', { name: 'Rà soát quy trình vận hành quý IV' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Kiểm tra biểu mẫu bàn giao', { exact: true })).toBeVisible();

    // Add a checklist item
    const checklistInput = drawer.getByRole('textbox', { name: 'Thêm mục bảng kiểm' });
    await checklistInput.fill('Gửi biên bản tổng hợp');
    await checklistInput.press('Enter');
    await expect(drawer.getByText('Gửi biên bản tổng hợp', { exact: true })).toBeVisible();

    // Trigger soft-guard when clicking Hoàn thành công việc on blocked task t-101
    await drawer.getByRole('button', { name: 'Hoàn thành công việc' }).click();
    const alertDialog = page.getByRole('alertdialog');
    await expect(alertDialog).toBeVisible();
    await expect(
      alertDialog.getByText('Công việc đang bị chặn bởi đầu việc tiên quyết'),
    ).toBeVisible();
    await alertDialog.getByRole('button', { name: 'Vẫn chuyển sang Hoàn thành' }).click();
    await expect(alertDialog).toBeHidden();

    // Close drawer
    await drawer.getByRole('button', { name: /Đóng/i }).first().click();

    // 3. Manage Company Tags (DIRECTOR)
    await page.getByRole('button', { name: 'Quản lý nhãn' }).click();
    const tagDialog = page.getByRole('dialog');
    await expect(tagDialog.getByText('Quản lý nhãn công ty')).toBeVisible();
    await tagDialog.getByLabel('Tên nhãn mới').fill('Sprint Q4');
    await tagDialog.getByRole('button', { name: 'Thêm nhãn' }).click();
    await expect(
      tagDialog.getByRole('list', { name: 'Danh sách nhãn công ty' }).getByText('Sprint Q4', { exact: true }),
    ).toBeVisible();
    await tagDialog.getByRole('button', { name: 'Đóng' }).first().click();

    // 4. Create a recurring task with a tag
    await page.getByRole('button', { name: 'Giao việc', exact: true }).click();
    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel('Tên công việc').fill('Họp giao ban đầu tuần');
    await createDialog.getByRole('button', { name: 'Sprint Q4', exact: true }).click();
    await createDialog.getByRole('combobox', { name: 'Chu kỳ lặp lại' }).click();
    await page.getByRole('option', { name: 'Hằng tuần', exact: true }).click();
    await createDialog.getByRole('button', { name: 'Giao việc', exact: true }).click();

    await expect(
      page.getByRole('button', { name: 'Họp giao ban đầu tuần', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Lặp hằng tuần').first()).toBeVisible();
  });

  test('hides Quản lý nhãn button for EMPLOYEE role', async ({ page }) => {
    await installApiMocks(page, { role: 'EMPLOYEE' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tất cả công việc' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Quản lý nhãn' })).toHaveCount(0);
  });
});
