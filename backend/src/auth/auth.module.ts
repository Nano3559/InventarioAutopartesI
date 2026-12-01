import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { User } from '../entities/user.entity';
import { TerminalSession } from '../entities/terminal-session.entity';
import { secretoJwt } from '../common/env';

@Module({
  imports: [
    PassportModule,
    TypeOrmModule.forFeature([User, TerminalSession]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: secretoJwt(),
        signOptions: { expiresIn: '8h' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
