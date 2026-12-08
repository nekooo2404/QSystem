import * as stylex from '@stylexjs/stylex';

export const ssoStyles = stylex.create({
  pageCenter: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
  },
  authCard: {
    width: '100%',
    maxWidth: '440px',
  },
  shellContainer: {
    width: '100%',
    maxWidth: '1080px',
    marginInline: 'auto',
    padding: '24px',
  },
  form: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  rowBetween: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    flexWrap: 'wrap',
  },
  tabRow: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  kpiGrid: {
    width: '100%',
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '12px',
  },
  monoBox: {
    fontFamily: 'monospace',
    wordBreak: 'break-all',
    padding: '12px',
    borderRadius: '8px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--astryx-border-subtle, #d4d4d8)',
  },
  tableWrap: {
    width: '100%',
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '14px',
  },
  th: {
    textAlign: 'left',
    padding: '10px 12px',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'var(--astryx-border-subtle, #e4e4e7)',
    fontWeight: 600,
  },
  td: {
    padding: '10px 12px',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'var(--astryx-border-subtle, #f4f4f5)',
    verticalAlign: 'top',
  },
});
