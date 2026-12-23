import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CoreModule } from './core.module';

describe('CoreModule', () => {
  it('should compile with the configuration and an open connection', async () => {
    const module = await Test.createTestingModule({
      imports: [CoreModule],
    }).compile();

    expect(module.get(ConfigService).get('storage.bucket')).toBeDefined();
    expect(module.get(DataSource).isInitialized).toBe(true);
    await module.close();
  }, 30000);
});
