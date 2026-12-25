import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/services/api-error'
import { fetchHealth } from '../api'
import { BackendStatus } from './BackendStatus'

vi.mock('../api', () => ({ fetchHealth: vi.fn() }))
const fetchHealthMock = vi.mocked(fetchHealth)

describe('BackendStatus', () => {
  it('shows the backend as connected when the health check succeeds', async () => {
    fetchHealthMock.mockResolvedValue({ status: 'healthy', application: 'DSH AI Brain', version: '1.0.0' })

    render(<BackendStatus />)

    expect(screen.getByRole('status')).toHaveTextContent('Checking connection')
    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('DSH AI Brain v1.0.0 is healthy.')).toBeInTheDocument()
  })

  it('shows the error and recovers after retry', async () => {
    fetchHealthMock
      .mockRejectedValueOnce(
        new ApiError({ kind: 'network', code: 'network_error', message: 'Cannot reach the server.' }),
      )
      .mockResolvedValueOnce({ status: 'healthy', application: 'DSH AI Brain', version: '1.0.0' })

    render(<BackendStatus />)

    expect(await screen.findByText('Unable to connect')).toBeInTheDocument()
    expect(screen.getByText('Cannot reach the server.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(fetchHealthMock).toHaveBeenCalledTimes(2)
  })

  it('never shows the backend error message', async () => {
    fetchHealthMock.mockRejectedValue(
      new ApiError({
        kind: 'http',
        status: 503,
        code: 'service_unavailable',
        message: 'connection to 10.0.0.5:5432 refused',
        requestId: 'req-123',
      }),
    )

    render(<BackendStatus />)

    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again shortly.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/10\.0\.0\.5/)).not.toBeInTheDocument()
    expect(screen.getByText('Reference: req-123')).toBeInTheDocument()
  })

  it('uses a generic message for other HTTP failures', async () => {
    fetchHealthMock.mockRejectedValue(
      new ApiError({ kind: 'http', status: 404, code: 'not_found', message: 'Route /api/v1/health missing' }),
    )

    render(<BackendStatus />)

    expect(await screen.findByText('The health check failed. Please try again.')).toBeInTheDocument()
    expect(screen.queryByText(/Route/)).not.toBeInTheDocument()
  })
})
