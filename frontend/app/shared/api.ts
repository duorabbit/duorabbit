import createClient from 'openapi-fetch'
import type { paths } from '~/contract.gen'
export const api = createClient<paths>()
