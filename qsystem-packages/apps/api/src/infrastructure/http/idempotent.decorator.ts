import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_METADATA_KEY = 'qsystem:idempotent';

/**
 * Opt-in decorator enabling `IdempotencyInterceptor` for a specific business
 * mutation endpoint (e.g. task creation, CRM customer/deal creation, payroll
 * generation, background job enqueue).
 *
 * Auth endpoints and unauthenticated requests are always excluded even if
 * this decorator were accidentally applied.
 */
export const Idempotent = () => SetMetadata(IDEMPOTENT_METADATA_KEY, true);
