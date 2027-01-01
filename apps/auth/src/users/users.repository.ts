import { BaseRepository } from '@app/common';
import { User } from './users.entity.js';
import { Logger } from '@nestjs/common';

export class UsersRepository extends BaseRepository<User> {
  protected logger: Logger = new Logger(UsersRepository.name);

  // create
  create(user: User): Promise<User> {
    return this.repo.save(user);
  }
}
