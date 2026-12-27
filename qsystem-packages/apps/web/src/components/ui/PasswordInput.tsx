'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { InputGroup } from '@astryxdesign/core/InputGroup';
import { TextInput, type TextInputProps } from '@astryxdesign/core/TextInput';
import { borderVars, colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Eye, EyeOff } from 'lucide-react';

const passwordStyles = stylex.create({
  group: {
    display: 'flex',
    alignItems: 'stretch',
    width: '100%',
  },
  revealButton: {
    alignSelf: 'stretch',
    height: 'auto',
    minHeight: 0,
    backgroundColor: colorVars['--color-background-surface'],
    borderWidth: borderVars['--border-width'],
    borderStyle: 'solid',
    borderColor: colorVars['--color-border-emphasized'],
    borderInlineStartWidth: '0px',
    borderStartStartRadius: '0px',
    borderEndStartRadius: '0px',
    borderStartEndRadius: radiusVars['--radius-element'],
    borderEndEndRadius: radiusVars['--radius-element'],
    color: colorVars['--color-icon-secondary'],
    flexShrink: 0,
    '@media (hover: hover)': {
      ':hover': {
        color: colorVars['--color-icon-primary'],
      },
    },
  },
  revealButtonError: {
    borderColor: colorVars['--color-border-error'],
  },
});

export interface PasswordInputProps
  extends Omit<TextInputProps, 'type' | 'isLabelHidden' | 'width'> {
  revealLabel?: string;
  hideLabel?: string;
  iconSize?: number;
}

/**
 * Full-width password field with an attached visibility toggle aligned cleanly
 * with standard standalone `TextInput` fields.
 */
export function PasswordInput({
  label,
  description,
  isRequired,
  isOptional,
  isDisabled,
  size,
  status,
  labelTooltip,
  revealLabel = 'Hiện mật khẩu',
  hideLabel = 'Ẩn mật khẩu',
  iconSize = 16,
  ref,
  ...inputProps
}: PasswordInputProps) {
  const [revealed, setRevealed] = React.useState(false);

  return (
    <InputGroup
      label={label}
      description={description}
      isRequired={isRequired}
      isOptional={isOptional}
      isDisabled={isDisabled}
      size={size}
      status={status}
      labelTooltip={labelTooltip}
      xstyle={passwordStyles.group}
    >
      <TextInput
        {...inputProps}
        ref={ref}
        label={label}
        isLabelHidden
        isRequired={isRequired}
        isOptional={isOptional}
        isDisabled={isDisabled}
        size={size}
        type={revealed ? 'text' : 'password'}
        width="100%"
        status={status ? { type: status.type } : undefined}
      />
      <Button
        type="button"
        variant="ghost"
        size={size}
        isIconOnly
        isDisabled={isDisabled}
        aria-pressed={revealed}
        label={revealed ? hideLabel : revealLabel}
        xstyle={[
          passwordStyles.revealButton,
          status?.type === 'error' && passwordStyles.revealButtonError,
        ]}
        icon={
          revealed ? (
            <EyeOff size={iconSize} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Eye size={iconSize} strokeWidth={1.5} aria-hidden="true" />
          )
        }
        onClick={() => setRevealed((prev) => !prev)}
      />
    </InputGroup>
  );
}
