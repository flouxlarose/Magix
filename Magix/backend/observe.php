<?php
    header("Content-Type: application/json");
    require_once("action/observeAction.php");

    $action = new observeAction();
    $data = $action->execute();

    echo json_encode($data["result"]);
