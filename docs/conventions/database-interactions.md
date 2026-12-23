# New Table Interactions with React Query

## 🎯 **Rule: Always Use React Query with Separated Database Logic**

When adding new database table interactions in OpenMarch, **always create both a database function file and a React Query hook file**. This ensures separation of concerns, better testability, and improved developer experience.

## 📋 **Required Steps for New Tables**

### 0. **Figure out if you're only creating 'inTransaction' functions**

In a table management file, we typically have two types of database functions for `create`, `update`, and `delete`:

1. `{action}TableItemInTransaction` - (e.g. `createItemInTransaction`)
   1. Accepts a `DbTransaction` as a `tx` parameter
   1. Where the core logic of the query is
1. `{action}TableItem` - (e.g. `createItem`)
   1. Accepts a `DbConnection` as a `db` parameter
   1. Doesn't have much logic in it
   1. Wraps the `...InTransaction` equivalent around a `transactionWithHistory`
   1. Standalone function that uses its own history group

These are separate to cater to different needs. If we provided the non-`InTransaction` function, we are expecting that function to be called a lot on its own.

This is getting rarer and rarer as we often need database functions to be part of a larger transaction.

Because of this **by default, you should only provide the `{action}InTransaction` functions, not the standalone ones.** Only deviate from this if the user explicitly asks. The examples below are just for you to use for reference in case they ask for it.

### 1. **Create Database Function File**

Create a new file in `apps/desktop/src/db-functions/[tableName].ts`

**Template:**

```typescript
import { eq, inArray, and } from "drizzle-orm";
import {
    DbConnection,
    DbTransaction,
    transactionWithHistory,
} from "@/db-functions";
import { schema } from "@/global/database/db";

const { table_name } = schema;

/** How a table item is represented in the database */
export interface Database{tableName} {
    id: number;
    // Define other fields based on schema
}

// Only do this if it's needed to convert the real database values to something else
// I.e. integer -> boolean in sqlite
type RealDatabase{tableName} = typeof schema.table_name.$inferSelect;

export const realDatabase{tableName}ToDatabase{tableName} = (
    item: RealDatabase{tableName},
): Database{tableName} => {
    return {
        ...item,
        // Add any necessary transformations
    };
};

export interface New{tableName}Args {
    // Define required fields
}

interface RealNew{tableName}Args {
    // Define fields as they appear in database (e.g., boolean as 0|1)
}

const new{tableName}ArgsToRealNew{tableName}Args = (
    args: New{tableName}Args,
): RealNew{tableName}Args => {
    return {
        ...args,
        // Add any necessary transformations
    };
};


export interface Modified{tableName}Args {
    id: number;
    // Define optional fields
}

interface RealModified{tableName}Args {
    id: number;
    // Define fields as they appear in database
}

const modified{tableName}ArgsToRealModified{tableName}Args = (
    args: Modified{tableName}Args,
): RealModified{tableName}Args => {
    return {
        ...args,
        // Add any necessary transformations
    };
};

/**
 * Gets all items from the database.
 */
export async function get{tableName}s({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<Database{tableName}[]> {
    const result = await db.query.table_name.findMany();
    return result.map(realDatabase{tableName}ToDatabase{tableName});
}

/**
 * Gets a single item by ID.
 */
export async function get{tableName}ById({
    db,
    id,
}: {
    db: DbConnection | DbTransaction;
    id: number;
}): Promise<Database{tableName} | undefined> {
    const result = await db.query.table_name.findFirst({
        where: eq(schema.table_name.id, id),
    });
    return result
        ? realDatabase{tableName}ToDatabase{tableName}(result)
        : undefined;
}

/**
 * Creates new items in the database.
 */
// ONLY PROVIDE STANDALONE FUNCTION IF USER ASKS FOR IT
export async function create{tableName}s({
    newItems,
    db,
}: {
    newItems: New{tableName}Args[];
    db: DbConnection;
}): Promise<Database{tableName}[]> {
    if (newItems.length === 0) {
        console.warn("No new items to create");
        return [];
    }

    const transactionResult = await transactionWithHistory(
        db,
        "create{tableName}s",
        async (tx) => {
            return await create{tableName}sInTransaction({
                newItems,
                tx,
            });
        },
    );
    return transactionResult;
}

/**
 * Creates new items in the database.
 */
export const create{tableName}sInTransaction = async ({
    newItems,
    tx,
}: {
    newItems: New{tableName}Args[];
    tx: DbTransaction;
}): Promise<Database{tableName}[]> => {
    const createdItems = await tx
        .insert(schema.table_name)
        .values(newItems.map(new{tableName}ArgsToRealNew{tableName}Args))
        .returning();

    return createdItems.map(realDatabase{tableName}ToDatabase{tableName});
};

// ONLY PROVIDE STANDALONE FUNCTION IF USER ASKS FOR IT
export async function update{tableName}s({
    db,
    modifiedItems,
}: {
    db: DbConnection;
    modifiedItems: Modified{tableName}Args[];
}): Promise<Database{tableName}[]> {
    const transactionResult = await transactionWithHistory(
        db,
        "update{tableName}s",
        async (tx) => {
            return await update{tableName}sInTransaction({
                modifiedItems,
                tx,
            });
        },
    );
    return transactionResult;
}

/**
 * Updates existing items in the database.
 */
export const update{tableName}sInTransaction = async ({
    modifiedItems,
    tx,
}: {
    modifiedItems: Modified{tableName}Args[];
    tx: DbTransaction;
}): Promise<Database{tableName}[]> => {
    const updatedItems: Database{tableName}[] = [];
    const realModifiedItems = modifiedItems.map(
        modified{tableName}ArgsToRealModified{tableName}Args,
    );

    for (const modifiedItem of realModifiedItems) {
        const { id, ...updateData } = modifiedItem;
        const updatedItem = await tx
            .update(schema.table_name)
            .set(updateData)
            .where(eq(schema.table_name.id, id))
            .returning()
            .get();
        updatedItems.push(
            realDatabase{tableName}ToDatabase{tableName}(updatedItem),
        );
    }

    return updatedItems;
};

// ONLY PROVIDE STANDALONE FUNCTION IF USER ASKS FOR IT
export async function delete{tableName}s({
    itemIds,
    db,
}: {
    itemIds: Set<number>;
    db: DbConnection;
}): Promise<Database{tableName}[]> {
    if (itemIds.size === 0) return [];

    const response = await transactionWithHistory(
        db,
        "delete{tableName}s",
        async (tx) => {
            return await delete{tableName}sInTransaction({
                itemIds,
                tx,
            });
        },
    );
    return response;
}

/**
 * Deletes items from the database.
 */
export const delete{tableName}sInTransaction = async ({
    itemIds,
    tx,
}: {
    itemIds: Set<number>;
    tx: DbTransaction;
}): Promise<Database{tableName}[]> => {
    const deletedItems = await tx
        .delete(schema.table_name)
        .where(inArray(schema.table_name.id, Array.from(itemIds)))
        .returning();

    return deletedItems.map(realDatabase{tableName}ToDatabase{tableName});
};
```

### 2. **Create React Query Hook File**

Create a new file in `apps/desktop/src/hooks/queries/use[TableName].ts`

**Template:**

```typescript
import { db, schema } from "@/global/database/db";
import { eq } from "drizzle-orm";
import {
    queryOptions,
    mutationOptions,
    QueryClient,
} from "@tanstack/react-query";
import { queryClient } from "@/global/queryClient";
import { conToastError } from "@/utilities/utils";
import {
    DbConnection,
    Database{tableName},
    create{tableName}s,
    get{tableName}s,
    get{tableName}ById,
    realDatabase{tableName}ToDatabase{tableName},
    delete{tableName}s,
    update{tableName}sInTransaction,
} from "@/db-functions";

const { table_name } = schema;

const KEY_BASE = "{table_name}";

// Query key factory
export const {tableName}Keys = {
    all: () => [KEY_BASE] as const,
    byId: (id: number) => [KEY_BASE, "id", id] as const,
    // Add other specific keys as needed
};

const {tableName}Queries = {
    getAll: async (db: DbConnection): Promise<Database{tableName}[]> => {
        return await get{tableName}s({ db });
    },
    getById: async (
        db: DbConnection,
        id: number,
    ): Promise<Database{tableName} | undefined> => {
        return await get{tableName}ById({ db, id });
    },
};

/**
 * Query options for getting all items
 */
export const all{tableName}sQueryOptions = () => {
    return queryOptions<Database{tableName}[]>({
        queryKey: {tableName}Keys.all(),
        queryFn: async () => {
            return await {tableName}Queries.getAll(db);
        },
    });
};

export const {tableName}QueryByIdOptions = (id: number) => {
    return queryOptions<Database{tableName} | undefined>({
        queryKey: {tableName}Keys.byId(id),
        queryFn: async () => {
            return await {tableName}Queries.getById(db, id);
        },
    });
};

export const create{tableName}sMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (newItems: New{tableName}Args[]) =>
            create{tableName}s({ db, newItems }),
        onSuccess: (_, variables) => {
            // Invalidate all queries
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(`Error creating items`, e, variables);
        },
    });
};

export const update{tableName}sMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (modifiedItems: Modified{tableName}Args[]) =>
            update{tableName}s({ db, modifiedItems }),
        onSuccess: (_, variables) => {
            // Invalidate specific queries
            const itemIds = new Set<number>();
            for (const modifiedArgs of variables) itemIds.add(modifiedArgs.id);

            void qc.invalidateQueries({
                queryKey: Array.from(itemIds).map((id) =>
                    {tableName}Keys.byId(id),
                ),
            });
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(`Error updating items`, e, variables);
        },
    });
};

export const delete{tableName}sMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (itemIds: Set<number>) => delete{tableName}s({ db, itemIds }),
        onSuccess: (_, variables) => {
            // Invalidate all queries
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(`Error deleting items`, e, variables);
        },
    });
};
```

### 3. **Update Index Files**

Add exports to `apps/desktop/src/db-functions/index.ts`:

```typescript
export * from "./{tableName}";
```

Add exports to `apps/desktop/src/hooks/queries/index.ts`:

```typescript
export * from "./use{tableName}";
```

### 4. **Follow Naming Conventions**

- **Database File**: `[tableName].ts` (camelCase table name)
- **Hook File**: `use[TableName].ts` (PascalCase table name)
- **Function Names**: `get[TableNames]`, `create[TableNames]`, `update[TableNames]`, `delete[TableNames]`
- **Query Keys**: `[tableName]` (camelCase)
- **Types**: `Database[TableName]`, `New[TableName]Args`, `Modified[TableName]Args`

### 5. **Required Features**

✅ **Separation of Concerns**: Database logic separate from React Query logic
✅ **Type Safety**: Full TypeScript support with proper type transformations
✅ **Transaction Support**: All mutations use `transactionWithHistory`
✅ **History Integration**: Automatic undo/redo support
✅ **Smart Invalidation**: Selective cache invalidation
✅ **Error Handling**: Built-in error states with toast notifications
✅ **Loading States**: Automatic loading management
✅ **Data Transformation**: Proper conversion between database and application types

### 6. **Advanced Patterns**

#### **Complex Database Operations**

```typescript
// In db-functions/{tableName}.ts
export async function get{tableName}sWithRelatedData({
    db,
    filters,
}: {
    db: DbConnection;
    filters?: { status?: string; category?: string };
}): Promise<Database{tableName}[]> {
    const conditions = [];

    if (filters?.status) {
        conditions.push(eq(schema.table_name.status, filters.status));
    }
    if (filters?.category) {
        conditions.push(eq(schema.table_name.category, filters.category));
    }

    const query = db.query.table_name.findMany({
        where: conditions.length > 0 ? and(...conditions) : undefined,
        with: {
            relatedTable: true, // Include related data
        },
    });

    const result = await query;
    return result.map(realDatabase{tableName}ToDatabase{tableName});
}
```

#### **Custom Query Keys**

```typescript
// In hooks/queries/use{tableName}.ts
export const {tableName}Keys = {
    all: () => [KEY_BASE] as const,
    byId: (id: number) => [KEY_BASE, "id", id] as const,
    byStatus: (status: string) => [KEY_BASE, "status", status] as const,
    byCategory: (category: string) => [KEY_BASE, "category", category] as const,
    withRelated: () => [KEY_BASE, "withRelated"] as const,
};
```

#### **Complex Mutations**

```typescript
// In db-functions/{tableName}.ts
export interface ComplexUpdateRequest {
    modifiedItems: Modified{tableName}Args[];
    relatedUpdates?: RelatedTableArgs[];
    metadata?: { reason: string; userId: number };
}

export async function complexUpdate{tableName}s({
    db,
    request,
}: {
    db: DbConnection;
    request: ComplexUpdateRequest;
}): Promise<Database{tableName}[]> {
    const transactionResult = await transactionWithHistory(
        db,
        `Complex update: ${request.metadata?.reason || "Unknown"}`,
        async (tx) => {
            // Update main table
            const updatedItems = await update{tableName}sInTransaction({
                modifiedItems: request.modifiedItems,
                tx,
            });

            // Update related tables if needed
            if (request.relatedUpdates) {
                await updateRelatedTableInTransaction({
                    relatedUpdates: request.relatedUpdates,
                    tx,
                });
            }

            return updatedItems;
        },
    );
    return transactionResult;
}
```

#### **Writing Many Rows in One Edit**

Each awaited statement is a round trip to the database, so a loop that awaits one write per performer is slow. Hand the queries to `batchInTransaction` instead (ADR 0027). They run in the same transaction and order, and each result is what awaiting that query would give:

```typescript
import { batchInTransaction } from "@/db-functions/transactionBatch";

const results = await batchInTransaction(
  tx,
  modifiedItems.map(({ id, ...updateData }) =>
    tx
      .update(schema.table_name)
      .set(updateData)
      .where(eq(schema.table_name.id, id))
      .returning(),
  ),
  { stopAtMissingRow: true },
);
return results.map(([row], i) => {
  if (!row) refuse(`item ${modifiedItems[i]!.id} does not exist`);
  return row;
});
```

- Pass queries that haven't run: a builder without `.get()`, `.all()` or `.run()`, or `tx.all(sql...)`. A builder resolves to an array of rows, so take `[0]` for one row.
- `stopAtMissingRow` stops after the first query that returns no row. Use it where a loop would refuse a missing row, so nothing after it is written first.
- Reads that don't depend on each other can share a batch too. A query that needs an earlier one's result can't.
- Don't use a batch to skip a check. `transactionWithHistory` runs every commit-time check on every edit.
- An edit that needs to know where marchers are before it writes calls `readEditPositions(tx)`. It asks the resolver in memory only when that is proven to match the tables, and reads them otherwise.

#### **Showing Timeline Rows After an Edit**

The timeline's views follow what each edit commits, through the change log, rather than having
their queries invalidated. Pick the narrowest signal that covers what the view shows:

- **A position**, or anything worked out from one: `version` of the resolver store. It moves with
  every edit.
- **Who moves when** (`resolverSpans`: holds, keyframes, keep states): `spansVersion`. An edit that
  only changes where people go leaves it, so the view keeps what it worked out.
- **Rows of logged tables:** `timelineRowsEpoch(tables)`. While it hasn't moved since a read under
  `withTimelineWriteLock`, those rows are the tables' rows and needn't be read again. It moves for
  every batch after one that was lost.
- **Names, the `timelines` rows and Held marks** aren't in the change log: add the display version
  (`useTimelineViewVersions`).

What a view keeps is for drawing. An edit reads what it decides from inside its own transaction;
`viewStateBoundary.test.ts` stops the code that writes from importing these modules. Development
builds read the show again after each edit and log an error when a view is behind it
(`timelineViewsCheck.ts`).

## 🚫 **What NOT to Do**

- ❌ Don't put database logic directly in React Query hooks
- ❌ Don't skip the data transformation layer
- ❌ Don't forget to handle database-specific types (e.g., boolean as 0|1)
- ❌ Don't manually manage cache invalidation
- ❌ Don't skip transaction support
- ❌ Don't forget error handling with toast notifications

## ✅ **What to Always Do**

- ✅ Create separate database function files and React Query hook files
- ✅ Include proper TypeScript types with transformations
- ✅ Use `transactionWithHistory` for all mutations
- ✅ Put all of the core database logic in a "inTransaction" function that takes a transaction as an argument
- ✅ Implement smart cache invalidation
- ✅ Follow the established naming conventions
- ✅ Include comprehensive error handling
- ✅ Add data transformation functions
- ✅ Export both database functions and query options

## 🔄 **Migration Checklist**

When migrating existing table files:

1. ✅ Create database function file in `db-functions/`
2. ✅ Create React Query hook file in `hooks/queries/`
3. ✅ Update all components to use new query options
4. ✅ Remove old table file
5. ✅ Update imports throughout codebase
6. ✅ Test all functionality
7. ✅ Update documentation

## 📝 **Key Differences from Old Pattern**

- **Separation**: Database logic is now separate from React Query logic
- **Type Safety**: Explicit type transformations between database and application types
- **Query Options**: Uses `queryOptions` and `mutationOptions` instead of direct hooks
- **Error Handling**: Centralized error handling with toast notifications
- **History**: Automatic undo/redo integration through `transactionWithHistory`
- **ORM Usage**: Uses Drizzle rather than raw SQL from better-sqlite3
- **Renderer-first**: None of the database logic is stored in the main process

This rule ensures OpenMarch maintains a clean separation of concerns while providing a modern, efficient, and consistent approach to data management.
