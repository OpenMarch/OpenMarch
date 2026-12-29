# Component Database Interaction Patterns

This document outlines the recommended patterns for database interactions in OpenMarch, based on our feature-based co-location architecture.

## Core Principles

### 1. Feature-Based Co-location

Keep database logic close to the components that use it. This promotes maintainability and reduces cognitive overhead.

```txt
components/
├── FeatureName/
│   ├── FeatureNameUtils.ts          # Business logic, types, database operations
│   ├── FeatureName.tsx              # UI components
```

### 2. Transaction-Based Operations

Always use `transactionWithHistory()` for operations that modify multiple database entities or require undo/redo support.

### 3. Separation of Concerns

- **Business Logic**: Keep in `.ts` files alongside components
- **React Integration**: Use custom hooks for React Query mutations
- **Database Operations**: Use transaction functions from `@/db-functions`

## Pattern Structure

### Database Operations File (`FeatureName.ts`)

```typescript
import { transactionWithHistory } from "@/db-functions";
import {
  createBeatsInTransaction,
  updateBeatsInTransaction,
} from "@/db-functions";
import { db } from "@/global/database/db";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { beatKeys } from "@/hooks/queries";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";

// 1. Types and interfaces
export type FeatureDataType = {
  id: number;
  name: string;
  // ... other properties
};

// 2. Database operation functions (private, prefixed with '_')
//    This can still be exported for testing
export const _createFeatureData = async ({
  data,
  options,
}: {
  data: FeatureDataType;
  options?: SomeOptions;
}) => {
  // VERY IMPORTANT this is called with "await"
  await transactionWithHistory(db, "createFeatureData", async (tx) => {
    // Database operations here
    const result = await createSomeDataInTransaction({
      tx,
      newData: data,
    });

    // Additional operations if needed
    await updateRelatedDataInTransaction({
      tx,
      data: result,
    });
  });
};

// 3. React Query mutation hooks

/**
 * @param mutationFn - The mutation function to run
 * @param errorKey - The tolgee key to display on error (create one if it doesn't exist)
 * @param successKey - Optional, the tolgee key to display on success
 */
const useCreateFeatureMutation = <TArgs>(
  mutationFn: (args: TArgs) => Promise<void>,
  errorKey: string,
  successKey?: string,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      // Invalidate all of the relevant queries
      // Always invalidate beats first and wait for them to finish. This is important because measures rely on beats
      await queryClient.invalidateQueries({
        queryKey: beatKeys.all(),
      });
      void queryClient.invalidateQueries({
        queryKey: measureKeys.all(),
      });
      // ... more queries if needed

      if (successKey) toast.success(tolgee.t(successKey));
    },
    onError: (error) => {
      conToastError(tolgee.t(errorKey), error);
    },
  });
};

// 4. Public mutation hooks
export const useCreateFeatureData = () => {
  return useCreateFeatureMutation(
    _createFeatureData,
    "feature.createDataError",
  );
};

// 5. If needed, create more functions with the mutation
```

## Key Guidelines

### Transaction Usage

- **Always use `transactionWithHistory()`** for operations that:
  - Modify multiple database entities
  - Need undo/redo support
  - Should be atomic (all succeed or all fail)
- **Always `await` when using `transactionWithHistory()`**:
  - If this is not done, the database action may not finish in time for the query to be invalidated
  - This means that the UI will be stuck with the old state

```typescript
await transactionWithHistory(db, "operationName", async (tx) => {
  // All database operations here
  await createBeatsInTransaction({ tx, newBeats });
  await createMeasuresInTransaction({ tx, newMeasures });
});
```

### The write lock

The renderer has one connection, and a transaction on it stays open across many calls. A bare write
that lands inside another edit's transaction joins it and is lost if that edit rolls back, and a
second transaction fails to begin. So every write the renderer makes takes the same lock:

- `transactionWithHistory()`, undo and redo take it themselves.
- Wrap a write outside undo history in `withTimelineWriteLock()`, and open its transaction with
  `editTransaction()`, which has what was read meanwhile read again if it fails (both in
  `@/db-functions/history`):

```typescript
await withTimelineWriteLock(() =>
  editTransaction(db, (tx) => saveInTransaction({ tx, data })),
);
```

- Give an open show its undo triggers with `setUpUndoTriggers()`, not `createAllUndoTriggers()`.
- To read several tables as they stand between two edits, don't open a transaction. Read `db` inside
  `withTimelineWriteLock()`, or use `db.batch()`.
- **The lock isn't re-entrant.** Inside `transactionWithHistory()` or `withTimelineWriteLock()`, never
  call anything that takes it: it would wait for itself forever. Pass `tx` to an `...InTransaction`
  function instead.
- Do slow work (hashing, decoding, fetching) before taking it: every edit waits while it is held.
- Never hold it while a person has a dialog open: no edit could save until they close it.
- Text that is saved only once the typing pauses, as page notes are, registers its save with
  `onSavePendingTyping()`. Undo and redo then save it first (`savePendingTyping()`), and so does the
  desktop app before it closes the show, quits or opens another show. A show edited in place, without
  a working copy, isn't asked when another one opens. An undo holds the lock while the save settles,
  so the save has to ask for the lock before it returns and can't need it again after its write.

#### When the page goes

The connection is main's, so it outlives the page. When a page reloads, crashes or closes in the middle
of an edit, main rolls that edit back (`watchPage` in `database.services.ts`), and only the page that
began it can cause that. It happens on `did-navigate`, not `did-start-navigation`: the old page still
runs in between, and a navigation may come to nothing. Main also refuses statements and batches
from a replaced page, and the rest of an edit whose show was closed under it, since they would save on
their own or join the next page's edit.

In the web editor, a reload or crash needs none of this: its database is in a worker that ends with the
page, and only finished edits are copied to browser storage. Opening another show does, because the old
page runs until it reloads. The page waits for its open edit first (`betweenEdits` in
`web/renderer/handlers.ts`), and once the other show is open the worker refuses all of the old page's
SQL and audio calls. The new-show wizard writes its draft from the same page, so there the wait alone keeps
earlier edits out.

#### Audio files

The main process writes audio files, each write as one transaction (`writeAudio` in
`database.services.ts`). On desktop it uses a connection of its own; in the web editor every
connection is the same one, so an audio write during an edit would be part of that edit. Main can't
wait for an open edit by blocking, because the edit ends through later calls to the same thread. It
refuses the write instead, so:

- Hold `withTimelineWriteLock()` around `setSelectedAudioFile`, `deleteAudioFile`,
  `updateAudioFiles` and `insertAudioBytes` on `window.electron`. `AudioFile` and
  `applyDrillAudio()` do.
- `launchInsertAudioFileDialogue` opens a file dialog, so call it without the lock. Once a file is
  picked, main waits up to 30 seconds for the open edit to end and stores the music before the next one
  begins (`insertAudioFileBetweenEdits`). The web editor's picker is in the page, which takes the
  lock after the pick.
- `getSelectedAudioFile` needs no lock. It writes only when no file is selected, and leaves that for
  a later call if an edit is open.

Performer figures (`writePerformerFigures`) follow the same rule, though they aren't an edit: hold the
lock around the call. In a WAL file, a commit on another connection after an edit's first read makes
that edit's first write fail with "database is locked".

ESLint (`no-restricted-syntax`) refuses `db.transaction`, `editTransaction`, `db.insert`, `db.update` and `db.delete`
outside `withTimelineWriteLock()`, and taking the lock inside a call that holds it. It only reads one
file at a time: it can't see raw SQL (`db.run`), `db.with(...)`, a handle with another name, or a
function that takes the lock further down.

### Error Handling

- Use `conToastError()` with Tolgee keys for user-friendly error messages
- Include descriptive error keys in your i18n files
- Log technical details to console for debugging

```typescript
onError: (error) => {
    conToastError(tolgee.t("feature.operationError"), error);
},
```

### Query Invalidation

- Invalidate all relevant query keys after successful mutations
- Use the query key factories from `@/hooks/queries`
- Consider which queries might be affected by your operation
- An edit that fails needs no invalidation of its own: the app reads again whatever was read while
  the rolled-back edit was open (`rereadAfterRollbacks`). That covers queries only: a store that
  reads `db` itself, or a read put in the cache with `setQueryData`, reads under
  `withTimelineWriteLock()`

```typescript
onSuccess: () => {
    // Always invalidate beats first and wait for them to finish
    await queryClient.invalidateQueries({
        queryKey: beatKeys.all(),
    });
    void queryClient.invalidateQueries({
        queryKey: measureKeys.all(),
    });
},
```

### Generic Mutation Pattern

Create reusable mutation hooks for common patterns:

```typescript
const useFeatureMutation = <TArgs>(
  mutationFn: (args: TArgs) => Promise<void>,
  errorKey: string,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      // Common invalidation logic
    },
    onError: (error) => {
      conToastError(tolgee.t(errorKey), error);
    },
  });
};
```

## File Organization

### When to Keep Logic in Component Files

- **Feature-specific business logic**
- **Complex validation rules**
- **Domain-specific calculations**
- **Operations that involve multiple related entities**

### When to Use `db-functions/`

- **Generic database utilities**
- **Cross-feature operations**
- **Low-level database operations**
- **Shared database types and interfaces**

## Examples

### Good: Feature-Specific Logic

```typescript
// TempoGroup.ts
export const TempoGroupsFromMeasures = (measures: Measure[]): TempoGroup[] => {
  // Complex tempo group calculation logic
};

export const _updateTempoGroup = async ({ tempoGroup, newTempo }) => {
  transactionWithHistory(db, "updateTempoGroup", async (tx) => {
    // Update beats and measures together
  });
};
```

### Good: Generic Database Operations

```typescript
// db-functions/beat.ts
export const createBeatsInTransaction = async ({ tx, newBeats }) => {
  // Generic beat creation logic
};
```

## Testing Considerations

- Test business logic functions independently of React components
- Use real database operations in tests (no mocks)
- Test transaction rollback scenarios
- Verify query invalidation behavior

## Benefits of This Pattern

1. **Maintainability**: Related code lives together
2. **Discoverability**: Easy to find feature-specific logic
3. **Consistency**: Standardized error handling and query invalidation
4. **Type Safety**: Strong TypeScript typing throughout
5. **Undo/Redo**: Built-in support for complex operations
6. **Testing**: Business logic can be tested independently

## Migration Guide

When refactoring existing code to follow this pattern:

1. Move feature-specific logic from `db-functions/` to component files
2. Extract React Query mutations into custom hooks
3. Add proper error handling with Tolgee keys
4. Ensure all operations use `transactionWithHistory()`
5. Update query invalidation to be comprehensive
