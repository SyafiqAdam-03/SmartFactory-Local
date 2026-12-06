['deliveries','productions','inventories','inspections'].forEach(function(c){
  print(c, db[c].updateMany({}, {$set:{synced:false}}).modifiedCount)
})
