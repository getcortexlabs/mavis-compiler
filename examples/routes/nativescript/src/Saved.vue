<template>
  <Page>
    <StackLayout padding="24">
      <Label text="Saved places" fontSize="24" />
      <RouterLink to="/saved/Lisbon">
        <Button text="Visit Lisbon" />
      </RouterLink>
      <RouterLink to="/saved/Lima">
        <Button text="Visit Lima" />
      </RouterLink>
    </StackLayout>
  </Page>
</template>
