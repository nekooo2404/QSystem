import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as stylex from '@stylexjs/stylex';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Table } from '@astryxdesign/core/Table';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';

const overrides = stylex.create({
  stack: {
    marginTop: 8,
  },
  card: {
    marginBottom: 12,
  },
  button: {
    paddingInline: 20,
  },
  inputContainer: {
    marginBottom: 8,
  },
  inputControl: {
    minWidth: 200,
  },
  table: {
    marginTop: 4,
  },
});

function stripLayeredBlocksAndImports(css: string): string {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const withoutImports = withoutComments.replace(/@import\s+[^;]+;/g, '');

  let output = '';
  let i = 0;
  while (i < withoutImports.length) {
    if (withoutImports.startsWith('@layer', i)) {
      const braceStart = withoutImports.indexOf('{', i);
      const semi = withoutImports.indexOf(';', i);
      if (semi !== -1 && (braceStart === -1 || semi < braceStart)) {
        i = semi + 1;
        continue;
      }
      if (braceStart !== -1) {
        let depth = 1;
        let j = braceStart + 1;
        while (j < withoutImports.length && depth > 0) {
          if (withoutImports[j] === '{') depth += 1;
          else if (withoutImports[j] === '}') depth -= 1;
          j += 1;
        }
        i = j;
        continue;
      }
    }
    output += withoutImports[i];
    i += 1;
  }

  return output.trim();
}

describe('Astryx + StyleX foundation', () => {
  it('compiles stylex.create() overrides and renders core Astryx components without runtime errors', () => {
    const buttonProps = stylex.props(overrides.button);
    expect(buttonProps.className).toBeTruthy();

    const rows = [{ id: '1', name: 'QTask', status: 'Sẵn sàng' }];
    const columns = [
      { key: 'name', header: 'Mô-đun' },
      { key: 'status', header: 'Trạng thái' },
    ];

    render(
      <VStack gap={3} xstyle={overrides.stack} data-testid="foundation-stack">
        <Card xstyle={overrides.card} data-testid="foundation-card">
          <TextInput
            label="Tìm kiếm"
            value=""
            onChange={() => {}}
            containerXstyle={overrides.inputContainer}
            controlXstyle={overrides.inputControl}
          />
          <Button label="Lưu cấu hình" variant="primary" xstyle={overrides.button} />
          <Table data={rows} columns={columns} idKey="id" xstyle={overrides.table} />
        </Card>
      </VStack>,
    );

    const button = screen.getByRole('button', { name: 'Lưu cấu hình' });
    expect(button).toBeInTheDocument();
    for (const cls of buttonProps.className!.split(/\s+/)) {
      expect(button.className).toContain(cls);
    }

    const stack = screen.getByTestId('foundation-stack');
    const stackClass = stylex.props(overrides.stack).className!;
    for (const cls of stackClass.split(/\s+/)) {
      expect(stack.className).toContain(cls);
    }

    const card = screen.getByTestId('foundation-card');
    const cardClass = stylex.props(overrides.card).className!;
    for (const cls of cardClass.split(/\s+/)) {
      expect(card.className).toContain(cls);
    }

    expect(screen.getByRole('textbox', { name: 'Tìm kiếm' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('QTask')).toBeInTheDocument();
  });

  it('declares exact 6-layer order in layers.css and imports layers.css first in layout.tsx', () => {
    const layersCss = readFileSync(resolve(__dirname, '../src/app/layers.css'), 'utf8').trim();
    expect(layersCss).toBe('@layer reset, legacy, astryx-base, astryx-theme, app, utilities;');

    const layoutTsx = readFileSync(resolve(__dirname, '../src/app/layout.tsx'), 'utf8');
    const layersIdx = layoutTsx.indexOf("import './layers.css'");
    const globalsIdx = layoutTsx.indexOf("import './globals.css'");
    expect(layersIdx).toBeGreaterThanOrEqual(0);
    expect(globalsIdx).toBeGreaterThan(layersIdx);

    const firstImportIdx = layoutTsx.search(/^\s*import\s+/m);
    expect(layersIdx).toBe(firstImportIdx);

    expect(layoutTsx).toMatch(/IBM_Plex_Sans[\s\S]*weight:\s*\[[^\]]*'700'[^\]]*\]/);
    expect(layoutTsx).toMatch(/Be_Vietnam_Pro[\s\S]*weight:\s*\[[^\]]*'700'[^\]]*\]/);
    expect(layoutTsx).toMatch(/IBM_Plex_Mono[\s\S]*weight:\s*\[[^\]]*'700'[^\]]*\]/);
  });

  it('loads Astryx stylesheets in globals.css without unlayered resets', () => {
    const globalsCss = readFileSync(resolve(__dirname, '../src/app/globals.css'), 'utf8');
    const globalsWithoutComments = globalsCss.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(globalsWithoutComments).toContain("@import '@astryxdesign/core/reset.css';");
    expect(globalsWithoutComments).toContain("@import '@astryxdesign/core/astryx.css';");
    expect(globalsWithoutComments).toContain("@import '@qsystem/ui/styles.css';");
    expect(globalsWithoutComments).not.toMatch(/@import\s+[^;]*layer\(/);

    const legacyUiCss = readFileSync(
      resolve(__dirname, '../../../packages/ui/src/styles.css'),
      'utf8',
    );
    expect(legacyUiCss).toContain('@layer legacy {');

    const unlayered = stripLayeredBlocksAndImports(globalsCss);
    expect(unlayered).toBe('');
  });
});
