-- Seed the 5 standard Vietnamese enterprise QFlow workflow definitions & steps idempotently
-- so every fresh database (CI, staging, production) has defaults ready for all roles under qsystem_app RLS.

INSERT INTO "workflow_definitions" (
  "id", "tenant_id", "code", "name", "category", "description", "allow_self_approval", "is_active", "created_at", "updated_at"
) VALUES
  (
    'qflow_def_expense_claim',
    'qsystem-default',
    'EXPENSE_CLAIM',
    'Đề nghị thanh toán chi phí',
    'EXPENSE_CLAIM',
    'Trưởng phòng xác nhận, Kế toán kiểm tra chứng từ; khoản từ 10.000.000 ₫ cần Giám đốc phê duyệt.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'qflow_def_advance_payment',
    'qsystem-default',
    'ADVANCE_PAYMENT',
    'Đề nghị tạm ứng',
    'ADVANCE_PAYMENT',
    'Đề nghị tạm ứng công tác hoặc chi phí dự án có xác nhận trưởng bộ phận và kế toán.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'qflow_def_business_trip',
    'qsystem-default',
    'BUSINESS_TRIP',
    'Đơn đăng ký công tác',
    'BUSINESS_TRIP',
    'Đăng ký lịch công tác ngoài văn phòng, đồng bộ ghi nhận với phòng Nhân sự.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'qflow_def_procurement',
    'qsystem-default',
    'PROCUREMENT_REQUEST',
    'Yêu cầu mua sắm vật tư / hàng hóa',
    'PROCUREMENT_REQUEST',
    'Bộ phận Mua hàng thẩm định nhà cung cấp; giá trị từ 5.000.000 ₫ cần Giám đốc phê duyệt.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'qflow_def_asset_request',
    'qsystem-default',
    'ASSET_REQUEST',
    'Đề xuất cấp phát / bảo trì tài sản',
    'ASSET_REQUEST',
    'Xin cấp phát mới, thay thế hoặc sửa chữa máy tính, thiết bị làm việc.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("tenant_id", "code") DO NOTHING;

INSERT INTO "workflow_definition_steps" (
  "id", "definition_id", "step_index", "name", "required_role", "min_amount_vnd", "allow_delegation", "created_at"
)
SELECT
  v.step_id,
  d.id,
  v.step_index,
  v.name,
  v.required_role::"Role",
  v.min_amount_vnd,
  v.allow_delegation,
  CURRENT_TIMESTAMP
FROM (
  VALUES
    ('qflow_step_exp_0', 'EXPENSE_CLAIM', 0, 'Trưởng phòng xác nhận', 'MANAGER', NULL::BIGINT, true),
    ('qflow_step_exp_1', 'EXPENSE_CLAIM', 1, 'Kế toán kiểm tra chứng từ', 'ACCOUNTANT', NULL::BIGINT, true),
    ('qflow_step_exp_2', 'EXPENSE_CLAIM', 2, 'Giám đốc duyệt hạn mức cao', 'DIRECTOR', 10000000::BIGINT, true),
    ('qflow_step_adv_0', 'ADVANCE_PAYMENT', 0, 'Trưởng phòng phê duyệt', 'MANAGER', NULL::BIGINT, true),
    ('qflow_step_adv_1', 'ADVANCE_PAYMENT', 1, 'Kế toán duyệt giải ngân tạm ứng', 'ACCOUNTANT', NULL::BIGINT, true),
    ('qflow_step_trip_0', 'BUSINESS_TRIP', 0, 'Quản lý trực tiếp duyệt', 'MANAGER', NULL::BIGINT, true),
    ('qflow_step_trip_1', 'BUSINESS_TRIP', 1, 'Nhân sự (HR) ghi nhận công tác', 'HR', NULL::BIGINT, true),
    ('qflow_step_proc_0', 'PROCUREMENT_REQUEST', 0, 'Bộ phận Mua hàng thẩm định', 'BUYER', NULL::BIGINT, true),
    ('qflow_step_proc_1', 'PROCUREMENT_REQUEST', 1, 'Giám đốc duyệt ngân sách mua sắm', 'DIRECTOR', 5000000::BIGINT, false),
    ('qflow_step_asset_0', 'ASSET_REQUEST', 0, 'Quản lý tài sản kiểm tra tồn thiết bị', 'ASSET_MANAGER', NULL::BIGINT, true),
    ('qflow_step_asset_1', 'ASSET_REQUEST', 1, 'Quản lý phòng ban xác nhận', 'MANAGER', NULL::BIGINT, true)
) AS v(step_id, def_code, step_index, name, required_role, min_amount_vnd, allow_delegation)
JOIN "workflow_definitions" d
  ON d."tenant_id" = 'qsystem-default' AND d."code" = v.def_code
ON CONFLICT ("definition_id", "step_index") DO NOTHING;
