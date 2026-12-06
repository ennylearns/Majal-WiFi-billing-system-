import axios from 'axios'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from './types'

export function createAxiosTransport(baseURL: string, timeout = 30000): HttpTransport {
  const client = axios.create({
    baseURL,
    timeout,
    validateStatus: () => true,
  })

  return async function axiosTransport(
    request: HttpTransportRequest
  ): Promise<HttpTransportResponse> {
    try {
      const response = await client.request({
        method: request.method,
        url: request.url,
        data: request.data,
        params: request.params,
        headers: request.headers,
      })
      return {
        status: response.status,
        data: response.data,
      }
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) {
        return {
          status: error.response.status,
          data: error.response.data,
        }
      }
      throw error
    }
  }
}
