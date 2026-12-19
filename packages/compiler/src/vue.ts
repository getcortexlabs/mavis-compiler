import type {
  Bound,
  Cell,
  Elements,
  NavigationAttributes,
  RequestAttributes,
} from '@getcortexlabs/mavis-compiler-ui'
import type { VNodeProps } from 'vue'

/** A static attribute is text, so a number or a boolean can be written out: `min-lines="3"`. */
type Written<T> = T extends boolean ? T | 'true' | 'false' : T extends number ? T | `${number}` : T

/** `v-model` binds the value a control shows and changes. */
type Model<Props> = Props extends { onChange: (value: infer Value) => void }
  ? { modelValue: Value; 'onUpdate:modelValue'?: (value: Value) => void }
  : unknown

type Attributes<Props> = Props extends unknown
  ? {
      [Name in keyof Props as Name extends Bound | 'onChange' ? never : Name]: Written<Props[Name]>
    } & Model<Props>
  : never

type Template = Pick<VNodeProps, 'key'> & { class?: string }

type Generic = 'Navigation' | 'Request'

type Mavis = {
  [Name in Exclude<keyof Elements, Generic>]: (
    props: Attributes<Elements[Name]> & Template,
  ) => unknown
} & {
  Navigation: <Route extends string | number | object>(
    props: Attributes<NavigationAttributes<Route>> & Template,
  ) => unknown
  Request: <T>(props: Attributes<RequestAttributes<T>> & Template) => unknown
}

declare module 'vue' {
  interface GlobalComponents extends Mavis {}
  interface ComponentCustomProps extends Cell {}
}
