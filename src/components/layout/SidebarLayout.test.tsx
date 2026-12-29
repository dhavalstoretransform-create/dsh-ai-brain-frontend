import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { SidebarLayout } from './SidebarLayout'

function renderLayout() {
  return render(
    <SidebarLayout sidebarLabel="Conversations" sidebar={<a href="/c/1">First conversation</a>}>
      <button type="button">Content action</button>
    </SidebarLayout>,
  )
}

describe('SidebarLayout', () => {
  it('renders the sidebar as a labelled landmark beside the content', () => {
    renderLayout()

    expect(screen.getByRole('complementary', { name: 'Conversations' })).toHaveTextContent('First conversation')
    expect(screen.getByRole('button', { name: 'Content action' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens a drawer, moves focus into it and makes the content inert', async () => {
    renderLayout()
    const openButton = screen.getByRole('button', { name: 'Open conversations' })
    expect(openButton).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(openButton)

    const drawer = screen.getByRole('dialog', { name: 'Conversations' })
    expect(drawer).toHaveTextContent('First conversation')
    expect(screen.getByRole('button', { name: 'Close conversations' })).toHaveFocus()
    expect(openButton.closest('[inert]')).not.toBeNull()
  })

  it.each([
    ['Escape', async () => userEvent.keyboard('{Escape}')],
    ['the close button', async () => userEvent.click(screen.getByRole('button', { name: 'Close conversations' }))],
    ['the backdrop', async () => userEvent.click(screen.getByTestId('sidebar-backdrop'))],
  ])('closes with %s and returns focus to the open button', async (_name, close) => {
    renderLayout()
    const openButton = screen.getByRole('button', { name: 'Open conversations' })
    await userEvent.click(openButton)

    await close()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(openButton).toHaveFocus()
    expect(openButton.closest('[inert]')).toBeNull()
  })
})

describe('SidebarLayout closeKey', () => {
  it('closes the drawer when the key changes (e.g. after navigating)', async () => {
    const { rerender } = render(
      <SidebarLayout sidebarLabel="Conversations" sidebar={<a href="/c/1">First</a>} closeKey="/conversations">
        <p>Content</p>
      </SidebarLayout>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Open conversations' }))
    expect(screen.getByRole('dialog', { name: 'Conversations' })).toBeInTheDocument()

    rerender(
      <SidebarLayout sidebarLabel="Conversations" sidebar={<a href="/c/1">First</a>} closeKey="/conversations/1">
        <p>Content</p>
      </SidebarLayout>,
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
