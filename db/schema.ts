import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
export const products = sqliteTable('products', {
 id: text('id').primaryKey(), owner: text('owner').notNull(), data: text('data').notNull(), deleted: integer('deleted').notNull().default(0), updated: text('updated').notNull()
});
export const documents = sqliteTable('documents', {
 id: text('id').primaryKey(), owner: text('owner').notNull(), product: text('product').notNull(), name: text('name').notNull(), kind: text('kind').notNull(), mime: text('mime').notNull(), size: integer('size').notNull(), key: text('key').notNull()
});
export const preferences = sqliteTable('preferences', { owner: text('owner').primaryKey(), data: text('data').notNull() });
