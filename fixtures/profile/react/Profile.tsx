import { useState, useRef, useEffect } from 'react'
import { Button, Input, Stack, Text, Toggle } from '@getcortexlabs/mavis-compiler-react/ui'

type Address = { city: string; notes: string[] }
export default function Profile() {
  const [form, setForm] = useState({ name: '', newsletter: false })
  const [address, setAddress] = useState<Address>({ city: '', notes: [] })
  const [greeting, setGreeting] = useState(''),
    [edits, setEdits] = useState(0),
    [saved, setSaved] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    setGreeting(form.newsletter ? `${form.name}, subscribed` : form.name)
  }, [form.name, form.newsletter])
  useEffect(() => {
    if (mounted.current) {
      setSaved(false)
      setEdits((n) => n + 1)
      setAddress((a) => ({ ...a, notes: [...a.notes, `${form.name} in ${address.city}`] }))
    }
    mounted.current = true
  }, [form.name, address.city])
  function clear() {
    setForm({ name: '', newsletter: false })
    setAddress((a) => ({ ...a, city: '' }))
  }
  return (
    <Stack>
      <Input
        value={form.name}
        onChange={(name) => setForm((f) => ({ ...f, name }))}
        placeholder="Name"
      />
      <Input
        value={address.city}
        onChange={(city) => setAddress((a) => ({ ...a, city }))}
        placeholder="City"
      />
      <Toggle
        checked={form.newsletter}
        onChange={(newsletter) => setForm((f) => ({ ...f, newsletter }))}
      />
      <Text>{greeting}</Text>
      <Text>
        {edits} edits, {address.notes.length} notes
      </Text>
      {saved && <Text>Saved</Text>}
      <Button onClick={() => setSaved(true)}>Save</Button>
      <Button onClick={clear}>Clear</Button>
    </Stack>
  )
}
