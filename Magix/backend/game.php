<?php
    require_once("action/gameAction.php");
	
	$action = new gameAction();
	$data = $action->execute();
	
	echo json_encode($data["result"]);