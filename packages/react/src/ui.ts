import { createElement, type ReactNode } from 'react'
import type {
  Elements,
  NavigationAttributes,
  RequestAttributes,
  Style,
} from '@getcortexlabs/mavis-compiler-ui'

type Framed = { className?: string; style?: Style; children?: ReactNode }
type Holding = { children: ReactNode }
type Props<Name extends keyof Elements> = Elements[Name] & Framed

function primitive<Name extends keyof Elements, Given extends object = Props<Name>>(tag: Name) {
  return (props: Given) => createElement(tag, props)
}
export function Navigation<Route extends string | number | object>(
  props: NavigationAttributes<Route> & Framed,
) {
  return createElement<NavigationAttributes<Route> & Framed>('Navigation', props)
}
export const Tabs = primitive('Tabs')
export const Tab = primitive('Tab')
export const TextArea = primitive('TextArea')
export const Search = primitive<'Search', Elements['Search']>('Search')
export const DatePicker = primitive('DatePicker')
export const TimePicker = primitive('TimePicker')
export const Slider = primitive('Slider')
export const Menu = primitive('Menu')
export const WebView = primitive('WebView')
export const Video = primitive('Video')
export const Map = primitive('Map')
export const Image = primitive('Image')
export const Screen = primitive('Screen')
export const Toolbar = primitive('Toolbar')
export const Action = primitive('Action')
export const List = primitive('List')
export const ListItem = primitive<'ListItem', Elements['ListItem'] & Holding>('ListItem')
export const Picker = primitive('Picker')
export function Request<T>(props: RequestAttributes<T>) {
  return createElement<RequestAttributes<T>>('Request', props)
}
export const Socket = primitive<'Socket', Elements['Socket']>('Socket')
export const Form = primitive('Form')
export const Section = primitive('Section')
export const Progress = primitive('Progress')
export const Alert = primitive<'Alert', Elements['Alert']>('Alert')
export const Sheet = primitive<'Sheet', Elements['Sheet'] & Holding>('Sheet')
export const Column = primitive('Column')
export const Row = primitive('Row')
export const Stack = primitive('Stack')
export const Box = primitive('Box')
export const Grid = primitive('Grid')
export const Scroll = primitive('Scroll')
export const Glass = primitive('Glass')
export const GlassGroup = primitive('GlassGroup')
export const Text = primitive('Text')
export const Pressable = primitive<'Pressable', Props<'Pressable'> & Holding>('Pressable')
export const Button = primitive('Button')
export const Icon = primitive('Icon')
export const Input = primitive('Input')
export const Toggle = primitive('Toggle')
export const Transition = primitive<'Transition', Elements['Transition'] & Holding>('Transition')

/** The one-based numeric range used by the native list layouts. */
export function range(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i + 1)
}
