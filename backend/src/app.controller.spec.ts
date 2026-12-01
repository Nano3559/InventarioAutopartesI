import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;
  let queryMock: jest.Mock;

  beforeEach(async () => {
    queryMock = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: getDataSourceToken(),
          useValue: { query: queryMock },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('returns bounded liveness payload', () => {
      const res = appController.health();
      expect(res.ok).toBe(true);
      expect(res.status).toBe('up');
      expect(typeof res.timestamp).toBe('string');
    });

    it('returns ready when database responds', async () => {
      await expect(appController.readiness()).resolves.toEqual({
        ok: true,
        status: 'ready',
        db: 'up',
      });
    });

    it('throws 503 without internal details when database fails', async () => {
      queryMock.mockRejectedValueOnce(new Error('ECONNREFUSED 10.0.0.5:5432'));
      await expect(appController.readiness()).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });
});
