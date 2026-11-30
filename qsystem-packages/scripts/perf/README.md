# QSystem Performance & Scalability Benchmark Suite (Section 8)

Bộ công cụ benchmark thực tế với nhiều tài khoản đa phòng ban, dataset đại diện, kiểm tra tải hỗn hợp đọc/ghi, cold/warm/soak cache, và kiểm tra đồng thời WebSocket.

## 1. Mục tiêu SLO Enterprise (Section 8.3)

| Tiêu chí | Mục tiêu ban đầu | Metric kiểm tra |
| :--- | :---: | :--- |
| API đọc thông thường — p95 | `< 300ms` | `qsystem_read_ms` |
| API ghi thông thường — p95 | `< 500ms` | `qsystem_write_ms` |
| Dashboard phức tạp — p95 | `< 1000ms` | `qsystem_dashboard_ms` |
| Tỷ lệ HTTP 5xx | `< 0,1%` | `qsystem_http_5xx` |
| Tính đúng đắn dữ liệu (Data Integrity) | `100%` | `qsystem_data_integrity` |
| Availability / RPO / RTO | `99,9%` / `5 phút` / `30 phút` | Vận hành & Backup/PITR |

## 2. Khởi tạo Dataset đại diện đa phòng ban (60–500 user)

```bash
# Khởi tạo 60 tài khoản (10% DIRECTOR, 20% MANAGER, 70% EMPLOYEE) trên 6 phòng ban,
# 300 task, 150 khách hàng CRM, 120 cơ hội, 120 liên hệ, 60 hội thoại Messenger + 300 tin nhắn.
node scripts/perf/seed-perf-dataset.mjs

# Hoặc nâng quy mô lên 250 / 500 tài khoản:
PERF_USER_COUNT=250 node scripts/perf/seed-perf-dataset.mjs
```

Manifest tài khoản sẽ được xuất ra `scripts/perf/.perf-users.json` (đã nằm trong `.gitignore`).

## 3. Chạy HTTP Mixed Read/Write Benchmark

### Cách A — Dùng k6 (khuyến nghị cho 50–500 VU & Soak test)

```bash
# Cold cache (tránh cache hit ảo bằng filter/scope theo từng VU)
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=cold_cache scripts/perf/k6-load-test.js

# Warm cache / Normal (50 VU đọc + ghi hỗn hợp)
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=normal scripts/perf/k6-load-test.js

# High (100 VU), Stress (250 VU), Scale (500 VU)
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=high scripts/perf/k6-load-test.js
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=stress scripts/perf/k6-load-test.js
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=scale scripts/perf/k6-load-test.js

# Soak test (30 VU chạy liên tục 30 phút để phát hiện rò rỉ bộ nhớ / connection pool)
k6 run -e BASE_URL=http://127.0.0.1:3001 -e SCENARIO=soak scripts/perf/k6-load-test.js
```

### Cách B — Dùng Node.js (không cần cài k6)

```bash
node scripts/perf/http-benchmark.mjs --url=http://127.0.0.1:3001 --vus=30 --waves=3
```

## 4. Chạy WebSocket Concurrency & Fan-Out Benchmark

```bash
# Mở 40 kết nối Socket.IO đồng thời với 40 JWT khác nhau tới /social-chat,
# gửi 40 tin nhắn song song và xác minh 100% delivery + p95 fan-out latency.
node scripts/perf/ws-load-test.mjs --url=http://127.0.0.1:3001 --clients=40 --messages=40
```

## 5. Chẩn đoán PostgreSQL & Dọn dẹp

```bash
# Kiểm tra slow queries, index hit ratio, seq scans & connection pool
psql "$DATABASE_URL" -f scripts/perf/pg-diagnostics.sql

# Xóa sạch toàn bộ dữ liệu perf-* sau khi benchmark xong
node scripts/perf/seed-perf-dataset.mjs --cleanup
```

## 6. Verified 500-user run

```bash
PERF_USER_COUNT=500 node scripts/perf/seed-perf-dataset.mjs
node scripts/perf/http-benchmark.mjs --url=http://127.0.0.1:3001 --vus=500 --waves=3
```

The runner requires exactly the requested number of distinct identities, fails on
an SLO violation, and writes evidence to
`scripts/perf/results/http-benchmark-<timestamp>.json`. Repository SLO values are
targets only until this report exists.
