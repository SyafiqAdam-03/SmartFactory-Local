#!/bin/bash
# Deletes ALL test data in MongoDB on the IRIV (user accounts are kept). Does not touch Supabase.
docker exec mongo mongo smartfactory --quiet --eval "['deliveries','productions','inventories','inspections','auditlogs'].forEach(function(c){print(c, db[c].deleteMany({}).deletedCount)})"
