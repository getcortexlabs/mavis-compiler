#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import * as prompts from '@clack/prompts'
import { create } from './create.js'
import { ask } from './wizard.js'

const isInteractive = Boolean(
  process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== 'dumb' && !process.env.CI,
)

process.exitCode = await create(process.argv.slice(2), {
  cwd: process.cwd(),
  isInteractive,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  report(title, lines) {
    if (!isInteractive) {
      console.log([`${title}:`, ...lines.map((line) => `  ${line}`)].join('\n'))
      return
    }
    prompts.note(lines.join('\n'), title)
    prompts.outro('The guide is at https://mavis-compiler.getcortexlabs.com')
  },
  ask,
  install(manager, directory) {
    const installed = spawnSync(manager, manager === 'dart' ? ['pub', 'get'] : ['install'], {
      cwd: directory,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    return installed.status === 0
  },
})
