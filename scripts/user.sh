#!/bin/bash
docker exec mongo mongo smartfactory --quiet --eval 'db.users.find({},{name:1,email:1,role:1,_id:0}).forEach(printjson)'
