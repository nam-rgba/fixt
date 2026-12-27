import { NestFactory } from '@nestjs/core';
import { ProductsModule } from './products.module.js';

async function bootstrap() {
  const app = await NestFactory.create(ProductsModule);
  console.log(
    `Products service is running on port ${process.env.port ?? 3000}`,
  );
  await app.listen(process.env.port ?? 3000);
}
await bootstrap();
