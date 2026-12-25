import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { IconButton } from './IconButton'
import { Input } from './Input'
import { Spinner } from './Spinner'
import { Textarea } from './Textarea'

describe('Input', () => {
  it('forwards props and the ref', () => {
    const ref = { current: null as HTMLInputElement | null }
    render(
      <>
        <label htmlFor="email">Email</label>
        <Input id="email" ref={ref} aria-invalid defaultValue="a@example.com" />
      </>,
    )

    const input = screen.getByLabelText('Email')
    expect(ref.current).toBe(input)
    expect(input).toHaveValue('a@example.com')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('Textarea', () => {
  function Controlled({ maxRows }: { maxRows?: number }) {
    const [value, setValue] = useState('')
    return (
      <Textarea
        aria-label="Message"
        maxRows={maxRows}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        style={{ lineHeight: '20px', padding: 0, borderWidth: 0 }}
      />
    )
  }

  it('grows with its content and scrolls past maxRows', async () => {
    // jsdom has no layout: stub scrollHeight as 20px per line (line height is set inline below).
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
      return this.value.split('\n').length * 20
    })
    render(<Controlled maxRows={3} />)
    const textarea = screen.getByRole('textbox', { name: 'Message' })
    expect(textarea).toHaveAttribute('rows', '1')
    expect(textarea.style.height).toBe('20px')

    await userEvent.type(textarea, 'one{Shift>}{Enter}{/Shift}two')
    expect(textarea.style.height).toBe('40px')
    expect(textarea.style.overflowY).toBe('hidden')

    await userEvent.type(textarea, '{Shift>}{Enter}{/Shift}three{Shift>}{Enter}{/Shift}four')
    expect(textarea.style.height).toBe('60px')
    expect(textarea.style.overflowY).toBe('auto')
  })

  it('supports object and callback refs', () => {
    const objectRef = { current: null as HTMLTextAreaElement | null }
    const callbackRef = vi.fn()
    const { rerender } = render(<Textarea aria-label="A" ref={objectRef} />)
    expect(objectRef.current).toBeInstanceOf(HTMLTextAreaElement)

    rerender(<Textarea aria-label="A" ref={callbackRef} />)
    expect(callbackRef).toHaveBeenCalledWith(expect.any(HTMLTextAreaElement))
  })
})

describe('IconButton', () => {
  it('is named by its label and works as a button', async () => {
    const onClick = vi.fn()
    render(
      <IconButton label="New conversation" onClick={onClick}>
        <svg aria-hidden="true" />
      </IconButton>,
    )

    const button = screen.getByRole('button', { name: 'New conversation' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveAttribute('title', 'New conversation')
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })
})

describe('Spinner', () => {
  it('announces its label', () => {
    render(<Spinner label="Loading history" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading history')
  })

  it('can be purely decorative', () => {
    render(<Spinner label={null} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
