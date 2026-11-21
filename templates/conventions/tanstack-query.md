
## Data fetching: TanStack Query

- One custom hook per resource or query, named `use<Resource>`; no raw `useQuery` calls scattered through components.
- Query keys come from a per-domain key factory (for example `deviceKeys.all` / `.lists()` / `.list(projectId)` / `.detail(id)`); extend the factory rather than inlining array keys. <!-- fill in: where the factories live. -->
- Mutations use `useMutation` and invalidate the affected query keys in `onSuccess` with `queryClient.invalidateQueries`; don't refetch by hand or sync local state.
- API calls go through the project's API layer (<!-- fill in: the axios instance / service module -->), not inline `fetch`/`axios` calls in a hook; the hook wraps TanStack Query around that layer.
- `isLoading`, `isError` and friends drive the UI directly; don't copy them into separate `useState` flags.
- Parse API responses with a schema (Zod or equivalent) rather than trusting raw payloads.
- A disabled query withholds the request, not the cached answer: after sign-out, a role change or a key change, check what the cache still serves.
