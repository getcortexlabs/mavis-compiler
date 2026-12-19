import { Box, Button, Grid, Icon, Text } from '@getcortexlabs/mavis-compiler-react/ui'
import type { Task } from './models'
import './TaskRow.css'

export default function TaskRow({ task, onToggle }: { task: Task; onToggle: () => void }) {
  return (
    <Grid columns="auto 1fr auto" className="row">
      <Box col={0} className="mark">
        {task.isDone ? (
          <Icon name="check-circle" className="icon done" />
        ) : (
          <Icon name="circle" className="icon" />
        )}
      </Box>
      <Text col={1} className="title">
        {task.title}
      </Text>
      <Button col={2} className="action" onClick={onToggle}>
        {task.isDone ? 'Undo' : 'Done'}
      </Button>
    </Grid>
  )
}
