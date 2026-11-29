# Files Feature (Frontend)

## Responsibility
Document repository UI: list/grid views, folder filtering, search, presigned S3 upload, download, rename, delete, and storage quota summary.

## Entry Points
- Public API: `src/features/files/index.ts`
- Route wrapper: `src/app/(workspace)/files/page.tsx`

## Structure
- `api/files.api.ts`: Centralized `/api/files` calls (`listFilesApi`, `presignFileUploadApi`, `getFileDownloadUrlApi`, `renameFileApi`, `deleteFileApi`).
- `types/files.types.ts`: Row, folder, filter, and storage constants.
- `utils/files.utils.ts`: Formatting, PDF/local blob download, and storage helpers.
- `components/FilesWorkspace.tsx`: Workspace presentation and dialogs.

## Tests
- `apps/web/test/files-page.spec.tsx`
- `apps/web/e2e/console-ui.spec.ts` (Step 5)
