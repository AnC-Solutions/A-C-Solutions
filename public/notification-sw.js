self.addEventListener('push',event=>{
  // No sensitive HR data appears on lock screens.
  event.waitUntil(self.registration.showNotification('A&C Solutions',{
    body:'You have a new workspace notification. Open the app to view it.',
    tag:'ac-workspace-alert'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/portal'));
});
