import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/current-user.decorator';
import { TerminalService } from './terminal.service';

@Controller('terminal/sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class TerminalController {
  constructor(private terminalService: TerminalService) {}

  @Get()
  findAll() {
    return this.terminalService.findAll();
  }

  @Post()
  crear(
    @Body() body: { locationId: number; horas?: number; etiqueta?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.terminalService.crear(body, user);
  }

  @Delete(':id')
  revocar(@Param('id', ParseIntPipe) id: number) {
    return this.terminalService.revocar(id);
  }
}
