docker exec mongo mongo smartfactory --quiet --eval "printjson({d:
db.deliveries.countDocuments({synced:false}), p:
db.productions.countDocuments({synced:false}), i:
db.inventories.countDocuments({synced:false})})"
