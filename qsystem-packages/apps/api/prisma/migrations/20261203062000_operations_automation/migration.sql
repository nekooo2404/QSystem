-- Only identity, label and unit from the current tenant's product catalog.
CREATE FUNCTION app_purchase_catalog()
RETURNS TABLE(id TEXT, sku TEXT, name TEXT, unit TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p.id,p.sku,p.name,p.unit FROM product_catalog_items p
 WHERE p.is_active AND p.tenant_id=COALESCE(NULLIF(current_setting('app.current_tenant_id',true),''),'qsystem-default')
 AND NULLIF(current_setting('app.current_user_id',true),'') IS NOT NULL
 ORDER BY p.name
$$;
REVOKE ALL ON FUNCTION app_purchase_catalog() FROM PUBLIC;
ALTER TABLE hrm_employee_profiles ADD COLUMN insurance_expires_at DATE,
  ADD COLUMN benefits_summary TEXT, ADD COLUMN work_history TEXT, ADD COLUMN education_history TEXT;

-- Fixed, parameterless, idempotent daily reminder. No arbitrary recipients or messages.
CREATE FUNCTION app_hrm_reminders()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE n INTEGER;
BEGIN
  WITH upcoming AS (
    SELECT c.id AS record_id, c.user_id, c.end_date AS due, 'CONTRACT_EXPIRY'::TEXT AS kind,
      'Hợp đồng lao động cần xử lý'::TEXT AS title, c.contract_no AS ref
    FROM hrm_contracts c WHERE c.status='ACTIVE' AND c.end_date IS NOT NULL
      AND c.end_date BETWEEN (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 1 AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 30
    UNION ALL
    SELECT p.id,p.user_id,p.insurance_expires_at,'INSURANCE_EXPIRY',
      'Bảo hiểm nhân sự cần kiểm tra',''
    FROM hrm_employee_profiles p WHERE p.insurance_expires_at IS NOT NULL
      AND p.insurance_expires_at BETWEEN (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 1 AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 30
  ), recipients AS (
    SELECT DISTINCT r.id,r.email,COALESCE(r.tenant_id,'qsystem-default') tenant_id,
      u.record_id,u.due,u.kind,u.title,u.ref
    FROM upcoming u JOIN users employee ON employee.id=u.user_id
    JOIN users r ON COALESCE(r.tenant_id,'qsystem-default')=COALESCE(employee.tenant_id,'qsystem-default')
      AND r.status='ACTIVE' AND (r.id=employee.id OR r.role IN ('DIRECTOR','HR'))
    WHERE (u.due-(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) IN (30,14,7,1,0,-1)
  )
  INSERT INTO notifications(id,channel,recipient,recipient_id,event_id,notification_type,payload,status,tenant_id,created_at,updated_at)
  SELECT 'hrm-alert-'||md5(id||record_id||kind||due::text||(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text),
    'SOCKET',email,id,kind||':'||record_id||':'||due::text||':'||(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text,kind,
    jsonb_build_object('type',kind,'title',title,'body',concat(ref,' · Hạn ',due::text),'href','/org?muc=ho-so'),
    'PENDING',tenant_id,now(),now() FROM recipients
  ON CONFLICT (event_id,recipient_id,notification_type) DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app_hrm_reminders() FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='qsystem_app') THEN
 GRANT EXECUTE ON FUNCTION app_purchase_catalog() TO qsystem_app;
 GRANT EXECUTE ON FUNCTION app_hrm_reminders() TO qsystem_app;
END IF; END $$;
