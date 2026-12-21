// The session change unmounts the account page before the project route has loaded.
export const setupTransition: InjectionKey<ComputedRef<HTMLElement | null>> = Symbol()
