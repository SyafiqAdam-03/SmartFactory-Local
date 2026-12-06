#!/bin/bash
# Loads the demo scenario straight into the API (same data as the Node-RED "Load demo scenario" button).
API=localhost:4000/api
KEY=change-this-key
post() { curl -s -X POST "$API/$1" -H "x-api-key: $KEY" -H "Content-Type: application/json" -d "$2"; echo; }

echo "--- deliveries ---"
post deliveries '{"batchNo":"DLV-8001","sku":"WD-BLU-1TB-001","productName":"WD Blue 1TB Internal HDD","productType":"HDD","supplier":"Assembly Plant A","qty":1000,"badSectorCount":0}'
post deliveries '{"batchNo":"DLV-8002","sku":"WD-BLK-2TB-NVME","productName":"WD Black 2TB NVMe M.2 SSD","productType":"SSD","supplier":"Assembly Plant B","qty":500,"thermalPeakC":84,"throttleEvents":7}'
post deliveries '{"batchNo":"DLV-8003","sku":"WD-BLU-1TB-001","productName":"WD Blue 1TB Internal HDD","productType":"HDD","supplier":"Contract Assembler C","qty":300}'

echo "--- inventory ---"
post inventory '{"itemCode":"WD-BLU-1TB-001","itemName":"WD Blue 1TB Internal HDD","location":"Warehouse A, Rack 12","stockQty":850,"reorderLevel":200}'
post inventory '{"itemCode":"WD-BLK-2TB-NVME","itemName":"WD Black 2TB NVMe M.2 SSD","location":"Warehouse B, Secure Rack 04","stockQty":45,"reorderLevel":150}'

echo "--- production ---"
post production '{"machineId":"Assembly Line 1","shift":"A","unitsProduced":120,"unitsDefective":3,"defectType":"Cosmetic"}'
post production '{"machineId":"Assembly Line 2","shift":"B","unitsProduced":110,"unitsDefective":6,"defectType":"Bad sector"}'
post production '{"machineId":"Burn-in Chamber 1","shift":"C","unitsProduced":95,"unitsDefective":9,"defectType":"Thermal throttling"}'
post production '{"machineId":"Thermal Test Rig 1","shift":"A","unitsProduced":100,"unitsDefective":2,"defectType":"Firmware mismatch"}'

echo "--- what MongoDB now holds ---"
docker exec mongo mongo smartfactory --quiet --eval "db.deliveries.find({},{batchNo:1,productType:1,status:1,failReasons:1,_id:0}).forEach(printjson)"
