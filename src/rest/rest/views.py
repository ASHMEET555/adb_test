from django.shortcuts import render
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
import json, logging, os
from pymongo import MongoClient

mongo_uri = 'mongodb://' + os.environ["MONGO_HOST"] + ':' + os.environ["MONGO_PORT"]
db = MongoClient(mongo_uri)['test_db']

def serialize_todo(document):
    """Turn one Mongo todo document into the JSON shape the API returns.

    ObjectId is not JSON-serializable, so id is the hex string. created_at
    is stored as a datetime and sent as an ISO string.
    """
    created_at = document.get("created_at")
    if hasattr(created_at, "isoformat"):
        created_at = created_at.isoformat()
    return {
        "id": str(document["_id"]),
        "description": document.get("description", ""),
        "createdAt": created_at,
    }


class TodoListView(APIView):

    def get(self, request):
        # Implement this method - return all todo items from db instance above.
        documents = db["todos"].find()
        items = [serialize_todo(document) for document in documents]
        return Response(items, status=status.HTTP_200_OK)

    def post(self, request):
        # Implement this method - accept a todo item in a mongo collection, persist it using db instance above.
        return Response({}, status=status.HTTP_200_OK)

