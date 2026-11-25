'use client';

import { Card } from '@astryxdesign/core/Card';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { routeBoundaryStyles } from '../route-boundaries.styles';

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const;

export default function WorkspaceLoading() {
  return (
    <div {...stylex.props(routeBoundaryStyles.workspaceLoadingWrap)}>
      <Card padding={6} xstyle={routeBoundaryStyles.workspaceLoadingCard}>
        <div
          role="status"
          aria-busy="true"
          aria-label="Đang tải không gian làm việc"
        >
          <VStack gap={2}>
            {SKELETON_ROWS.map((index) => (
              <Skeleton key={index} width="100%" height={36} radius={2} index={index} />
            ))}
          </VStack>
        </div>
      </Card>
    </div>
  );
}
