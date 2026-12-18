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
})
