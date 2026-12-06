#!/bin/bash
# Tests the QC endpoint on delivery DLV-8003 (a Blue HDD).
# Usage:  bash ~/qc.sh 5   -> 5 bad sectors  -> quarantined
#         bash ~/qc.sh 0   -> 0 bad sectors  -> passed
if ! [[ "$1" =~ ^[0-9]+$ ]]; then
  echo "Usage: bash ~/qc.sh <badSectorCount>   (for example 0 or 5)"
  exit 1
fi

read -s -p "Manager password: " PW; echo
TOKEN=$(curl -s -X POST localhost:4000/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"admin01@zazas.com\",\"password\":\"$PW\"}" | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
if [ -z "$TOKEN" ]; then
  echo "Login failed (wrong password, or the API is not running)"
  exit 1
fi

ID=$(docker exec mongo mongo smartfactory --quiet --eval "print(db.deliveries.findOne({batchNo:'DLV-8003'})._id.str)" 2>/dev/null)
if [ "${#ID}" -ne 24 ]; then
  echo "DLV-8003 not found (run: bash ~/demo.sh)"
  exit 1
fi

curl -s -X PATCH localhost:4000/api/deliveries/$ID/qc -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "{\"badSectorCount\":$1}"
echo
