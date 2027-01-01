import { CoreEntity } from '@app/common';
import { Column, Entity } from 'typeorm';

@Entity()
export class User extends CoreEntity {
  @Column()
  username: string;

  @Column()
  password: string;
}
