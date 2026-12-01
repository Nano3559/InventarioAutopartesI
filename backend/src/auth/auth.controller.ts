import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from './current-user.decorator';
import type { AuthUser } from './current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { UseGuards } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { User } from '../entities/user.entity';
import { LoginDto } from './dto/login.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    @InjectDataSource() private dataSource: DataSource,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  login(@Body() body: LoginDto) {
    return this.authService.login(body.email, body.password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    if (user.scope === 'terminal') {
      throw new UnauthorizedException(
        'La sesión de terminal no tiene perfil personal',
      );
    }
    const repo = this.dataSource.getRepository(User);
    const full = await repo.findOne({
      where: { id: user.id },
      relations: { tienda: true },
    });
    // AUD3-SEG-044: no serializar `undefined` cuando el usuario fue eliminado.
    if (!full || !full.activo) {
      throw new UnauthorizedException('Sesión inválida o usuario dado de baja');
    }
    return this.authService.safeUser(full);
  }
}
