import { useState } from 'react'
import { Button, Input, Stack, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Directory() {
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState(['Ana Lima', 'Bruno Reis', 'Carla Nunes', 'ana paula'])
  const wanted = query.trim().toLowerCase()
  const found = people.filter((name) => name.toLowerCase().includes(wanted))
  const first = found.filter((name) => name.startsWith('A')).length
  function add() {
    const name = query.trim()
    if (name === '' || people.includes(name)) return
    setPeople((previous) => [...previous, name])
    setQuery('')
  }
  return (
    <Stack>
      <Input value={query} onChange={setQuery} placeholder="Search or add" />
      <Text>
        {found.length} of {people.length}, {first} under A
      </Text>
      {query.endsWith(' ') && <Text>The space at the end is ignored</Text>}
      {found.map((name) => (
        <Text key={name}>{name.includes('ana') ? name.toUpperCase() : name}</Text>
      ))}
      <Button onClick={add}>Add</Button>
    </Stack>
  )
}
