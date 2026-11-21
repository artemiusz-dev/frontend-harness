
## Global client state: Redux Toolkit

- Server data (anything from the API) belongs in the data-fetching layer, not in Redux.
- Redux is for genuinely global client state: UI state shared across distant parts of the tree, auth/session state. State local to one component tree uses `useState` or `useReducer`.
- <!-- fill in: slice layout, where selectors live, whether `createAsyncThunk` is allowed. -->
