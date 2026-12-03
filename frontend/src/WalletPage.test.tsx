import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WalletPage from './WalletPage'
import { productRequest } from './productApi'

vi.mock('./productApi', () => ({ productRequest: vi.fn() }))

describe('WalletPage amount fields', () => {
  beforeEach(() => {
    vi.mocked(productRequest).mockImplementation(async (path: string) => ({
      data: path === 'me/wallet'
        ? { available: 250000, withdrawal_hold: 0, pending_release: 0, transactions: [], withdrawals: [], deposits: [], vnpay_sandbox_available: true }
        : null,
    }) as never)
  })

  it('keeps deposit and withdrawal amounts independent', async () => {
    render(<WalletPage accessToken="test-token" navigate={() => undefined} />)
    await screen.findByText('Ví của tôi')
    const [deposit, withdrawal] = screen.getAllByRole('spinbutton') as HTMLInputElement[]

    fireEvent.change(deposit, { target: { value: '250000' } })
    expect(deposit.value).toBe('250000')
    expect(withdrawal.value).toBe('100000')

    fireEvent.change(withdrawal, { target: { value: '50000' } })
    await waitFor(() => expect(deposit.value).toBe('250000'))
    expect(withdrawal.value).toBe('50000')
  })
})
