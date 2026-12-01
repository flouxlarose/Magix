<?php
    require_once("action/gameStateAction.php");
	
	$action = new gameStateAction();
	$data = $action->execute();
	
	echo json_encode($data["result"]);