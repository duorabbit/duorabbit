export const accountKeys = {
  all: ['access'] as const,
  access: () => accountKeys.all,
}
