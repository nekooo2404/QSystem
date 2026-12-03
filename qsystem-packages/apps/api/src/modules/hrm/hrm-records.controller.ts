import { Body, Controller, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, type RequestViewer } from '../../iam';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { HrmRecordsService } from './hrm-records.service';
@Controller(['api/v1/hrm','org/hrm'])
export class HrmRecordsController {
  constructor(@Inject(HrmRecordsService) private readonly records:HrmRecordsService,@Inject(AbilitiesFactory) private readonly abilities:AbilitiesFactory){}
  private viewer(user:RequestViewer|undefined){return this.abilities.resolveViewer({id:user?.id??'',role:user?.role??'EMPLOYEE'});}
  @Get('records') async list(@CurrentUser() user:RequestViewer|undefined){return this.records.list(await this.viewer(user));}
  @Post('decisions') async create(@CurrentUser() user:RequestViewer|undefined,@Body() body:unknown){return this.records.createDecision(await this.viewer(user),body);}
  @Patch('decisions/:id') async transition(@CurrentUser() user:RequestViewer|undefined,@Param('id') id:string,@Body() body:unknown){return this.records.transition(await this.viewer(user),id,body);}
}
