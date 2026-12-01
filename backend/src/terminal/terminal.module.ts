import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TerminalSession } from '../entities/terminal-session.entity';
import { TerminalController } from './terminal.controller';
import { TerminalService } from './terminal.service';

@Module({
  imports: [TypeOrmModule.forFeature([TerminalSession]), AuthModule],
  controllers: [TerminalController],
  providers: [TerminalService],
})
export class TerminalModule {}
