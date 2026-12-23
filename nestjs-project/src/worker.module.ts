import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Channel } from './channels/entities/channel.entity';
import { CoreModule } from './core/core.module';
import { QueueModule } from './queue/queue.module';
import { StorageModule } from './storage/storage.module';
import { User } from './users/entities/user.entity';
import { Video } from './videos/entities/video.entity';

/** Root of the worker process: no controllers and no guards. */
@Module({
  imports: [
    CoreModule,
    StorageModule,
    QueueModule.register('worker'),
    // Video relates to Channel, and Channel to User: TypeORM needs all three
    TypeOrmModule.forFeature([Video, Channel, User]),
  ],
})
export class WorkerModule {}
