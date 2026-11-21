
## Forms: React Hook Form + Zod

Standard shape of every form:

```tsx
const schema = z.object({
  // field definitions
});

type FormValues = z.infer<typeof schema>;

const {
  control,
  handleSubmit,
  formState: { errors },
} = useForm<FormValues>({
  resolver: zodResolver(schema),
  defaultValues: {/* ... */},
});
```

- Wire every field through `<Controller name="..." control={control} render={({ field }) => (...)} />`. <!-- fill in: forms that still use `register()` and are not a precedent. -->
- Validation lives in the Zod schema, never in ad-hoc `onChange` handlers or manual `if` checks.
- The schema and its inferred type live with the form, or in a shared `schemas/` file when reused. Look for an existing schema before writing a new one for the same data.
- Show errors from `formState.errors` through the UI kit's error/description props; don't hand-roll error placement.
- Submit through `handleSubmit(onSubmit)`; never wire a raw `onClick` to submit form data.
- <!-- fill in: field-specific rules, e.g. phone numbers validated with one library in the schema's `.refine()`, not a custom regex. -->
