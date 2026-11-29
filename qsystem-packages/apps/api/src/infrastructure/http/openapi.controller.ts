import { Controller, Get } from '@nestjs/common';
import { buildOpenApiSpec } from '@qsystem/contracts';
import { Public } from '../../iam';

@Controller('api/v1')
export class OpenApiController {
  @Public()
  @Get('openapi.json')
  getOpenApiSpec() {
    return buildOpenApiSpec({ version: '1.0.0' });
  }
}
