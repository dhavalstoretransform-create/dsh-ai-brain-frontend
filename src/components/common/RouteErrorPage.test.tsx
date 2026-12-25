import { render, screen } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteErrorPage } from './RouteErrorPage'

const SECRET = 'TypeError: user.profile is undefined at ProfileCard.tsx:42'

function Thrower(): never {
  throw new Error(SECRET)
}

function Layout() {
  return (
    <div>
      <header>Site header</header>
      <Outlet />
    </div>
  )
}

function renderAt(routes: Parameters<typeof createMemoryRouter>[0]) {
  return render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />)
}

describe('RouteErrorPage', () => {
  // React and React Router report the thrown error to console.error; keep test output clean.
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  afterEach(() => consoleError.mockClear())

  it('replaces a failing screen with a generic message and keeps the layout', () => {
    renderAt([
      {
        element: <Layout />,
        errorElement: <RouteErrorPage fullPage />,
        children: [{ errorElement: <RouteErrorPage />, children: [{ index: true, element: <Thrower /> }] }],
      },
    ])

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByText('Site header')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute('href', '/')
  })

  it('never shows the exception text', () => {
    renderAt([{ path: '/', element: <Thrower />, errorElement: <RouteErrorPage /> }])

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(SECRET)
    expect(document.body).not.toHaveTextContent('ProfileCard')
  })

  it('supplies its own frame when the layout itself fails', () => {
    renderAt([{ path: '/', element: <Thrower />, errorElement: <RouteErrorPage fullPage /> }])

    expect(screen.getByRole('main')).toContainElement(screen.getByRole('alert'))
  })
})
